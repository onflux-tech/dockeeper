package services

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

const (
	updateSagaTimeout    = 5 * time.Minute
	healthVerifyTimeout  = 60 * time.Second
	maxConcurrentPerHost = 2
	defaultCheckSchedule = "0 */6 * * *"

	UpdateOriginManual = "manual"
	UpdateOriginAuto   = "auto"
)

type UpdateTrigger struct {
	Origin string
	UserID string
	IP     string
}

// UpdateOrchestrator coordinates container image update checks and saga execution.
type UpdateOrchestrator struct {
	app                core.App
	registryAdapter    *RegistryAdapter
	digests            digestResolver
	registry           *channel.Registry
	bus                *events.Bus
	backups            backupRunner
	backupPollInterval time.Duration
	openUpdateStream   updateStreamOpener

	// Per-host semaphores to limit concurrent updates.
	hostSem sync.Map // serverID → chan struct{}
}

type digestResolver interface {
	GetLatestDigest(ctx context.Context, imageRef string) (string, error)
}

type backupRunner interface {
	TriggerBackup(ctx context.Context, policyID, userID, ip string) (string, error)
}

type updateStreamOpener func(ctx context.Context, serverID string, signal *agentpb.OpenDataStreamSignal) (<-chan agentpb.AgentDataStreamService_OpenDataStreamServer, error)

// NewUpdateOrchestrator creates a new orchestrator.
func NewUpdateOrchestrator(
	app core.App,
	registryAdapter *RegistryAdapter,
	channelReg *channel.Registry,
	bus *events.Bus,
	backups backupRunner,
) *UpdateOrchestrator {
	o := &UpdateOrchestrator{
		app:                app,
		registryAdapter:    registryAdapter,
		digests:            registryAdapter,
		registry:           channelReg,
		bus:                bus,
		backups:            backups,
		backupPollInterval: 2 * time.Second,
	}
	o.openUpdateStream = o.defaultOpenUpdateStream
	return o
}

// App returns the underlying core.App for use in route handlers.
func (o *UpdateOrchestrator) App() core.App {
	return o.app
}

// CheckResult describes one container's update status after a check.
type CheckResult struct {
	ContainerID   string `json:"container_id"`
	ContainerName string `json:"container_name"`
	ServerID      string `json:"server_id"`
	Image         string `json:"image"`
	CurrentDigest string `json:"current_digest,omitempty"`
	RemoteDigest  string `json:"remote_digest,omitempty"`
	UpdateAvail   bool   `json:"update_available"`
	DigestKnown   bool   `json:"digest_known"`
	Error         string `json:"error,omitempty"`
}

// CheckForUpdates iterates all containers (with update policies), queries the
// registry for new digests, and returns a list of results.
func (o *UpdateOrchestrator) CheckForUpdates(ctx context.Context) ([]CheckResult, error) {
	containers, err := o.app.FindRecordsByFilter(
		constants.CollContainers,
		"status = 'running'",
		"", 0, 0,
	)
	if err != nil {
		return nil, fmt.Errorf("list containers: %w", err)
	}

	var (
		mu      sync.Mutex
		results []CheckResult
		wg      sync.WaitGroup
		sem     = make(chan struct{}, 10) // max 10 parallel registry checks
	)

	for _, c := range containers {
		imageRef := c.GetString("image")
		if imageRef == "" {
			continue
		}

		// Skip pinned images.
		ref := ParseImageRef(imageRef)
		if ref.Digest != "" {
			continue
		}

		wg.Add(1)
		go func(rec *core.Record) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			runningDigest := rec.GetString("running_digest")

			result := CheckResult{
				ContainerID:   rec.Id,
				ContainerName: rec.GetString("name"),
				ServerID:      rec.GetString("server"),
				Image:         rec.GetString("image"),
				CurrentDigest: runningDigest,
				DigestKnown:   runningDigest != "",
			}

			remoteDigest, err := o.digests.GetLatestDigest(ctx, rec.GetString("image"))
			if err != nil {
				result.Error = err.Error()
				mu.Lock()
				results = append(results, result)
				mu.Unlock()
				return
			}

			result.RemoteDigest = remoteDigest

			if result.CurrentDigest != "" && remoteDigest != "" && remoteDigest != result.CurrentDigest {
				result.UpdateAvail = true
			}

			fresh, err := o.app.FindRecordById(constants.CollContainers, rec.Id)
			if err != nil {
				slog.Error("reload container for update check failed", "container", rec.Id, "error", err)
			} else {
				fresh.Set("update_digest", remoteDigest)
				fresh.Set("update_available", result.UpdateAvail)
				fresh.Set("last_update_check", time.Now().UTC())
				if err := o.app.Save(fresh); err != nil {
					slog.Error("save update_digest failed", "container", rec.Id, "error", err)
				}
			}

			// Publish event if update is available.
			if result.UpdateAvail && o.bus != nil {
				serverName := o.resolveServerName(result.ServerID)
				o.bus.Publish(events.Event{
					Type:          events.ImageUpdateAvailable,
					Severity:      events.SeverityInfo,
					ServerID:      result.ServerID,
					ServerName:    serverName,
					ContainerID:   rec.Id,
					ContainerName: result.ContainerName,
					Details: map[string]any{
						"image":          result.Image,
						"current_digest": result.CurrentDigest,
						"remote_digest":  remoteDigest,
					},
					Timestamp: time.Now().UTC(),
				})
			}

			mu.Lock()
			results = append(results, result)
			mu.Unlock()
		}(c)
	}

	wg.Wait()
	return results, nil
}

func (o *UpdateOrchestrator) ApplyPendingUpdates(ctx context.Context) {
	pending, err := o.pendingAutoUpdates()
	if err != nil {
		slog.Error("list pending auto updates failed", "error", err)
		return
	}

	for _, container := range pending {
		containerID := container.Id
		go func() {
			if err := o.ExecuteUpdate(context.Background(), containerID, UpdateTrigger{
				Origin: UpdateOriginAuto,
				UserID: "system",
				IP:     "auto-update",
			}); err != nil {
				slog.Error("auto-update failed", "container", containerID, "error", err)
			}
		}()
	}
}

func (o *UpdateOrchestrator) pendingAutoUpdates() ([]*core.Record, error) {
	policies, err := o.app.FindRecordsByFilter(
		constants.CollUpdatePolicies,
		"enabled = true && mode = 'auto'",
		"", 0, 0,
	)
	if err != nil {
		return nil, err
	}

	seen := make(map[string]bool, len(policies))
	pending := make([]*core.Record, 0, len(policies))
	for _, pol := range policies {
		containerID := pol.GetString("container")
		if containerID == "" || seen[containerID] {
			continue
		}

		container, err := o.app.FindRecordById(constants.CollContainers, containerID)
		if err != nil {
			continue
		}
		if !container.GetBool("update_available") ||
			container.GetString("status") != "running" ||
			container.GetString("compose_project") != "" {
			continue
		}
		seen[containerID] = true
		pending = append(pending, container)
	}
	return pending, nil
}

func countUnknownDigests(results []CheckResult) int {
	unknown := 0
	for _, result := range results {
		if !result.DigestKnown {
			unknown++
		}
	}
	return unknown
}

// ExecuteUpdate performs the full update saga for a single container.
func (o *UpdateOrchestrator) ExecuteUpdate(ctx context.Context, containerID string, trigger UpdateTrigger) error {
	container, err := o.app.FindRecordById(constants.CollContainers, containerID)
	if err != nil {
		return fmt.Errorf("find container: %w", err)
	}

	serverID := container.GetString("server")
	server, err := o.app.FindRecordById(constants.CollServers, serverID)
	if err != nil {
		return fmt.Errorf("find server: %w", err)
	}

	if server.GetString("status") != "online" {
		return fmt.Errorf("server %s is offline", serverID)
	}

	backupPolicies, err := o.matchedBackupPolicies(container, serverID, trigger.Origin)
	if err != nil {
		return fmt.Errorf("resolve update backups: %w", err)
	}

	// Acquire per-host semaphore.
	sem := o.getHostSem(serverID)
	select {
	case sem <- struct{}{}:
		defer func() { <-sem }()
	case <-ctx.Done():
		return fmt.Errorf("timeout waiting for host semaphore: %w", ctx.Err())
	}

	if timeout := updateSagaTimeoutFor(trigger.Origin, len(backupPolicies)); timeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}

	dockerContainerID := container.GetString("container_id")
	containerName := container.GetString("name")
	oldImage := container.GetString("image")
	newImage := oldImage // same ref, but with new digest after pull
	oldDigest := container.GetString("running_digest")
	targetDigest := container.GetString("update_digest")
	serverName := server.GetString("hostname")

	// Resolve registry auth.
	registryAuth := o.registryAdapter.AuthFor(oldImage)

	// Create update_history record.
	historyRec, err := o.createHistoryRecord(container, serverID, trigger.Origin)
	if err != nil {
		return fmt.Errorf("create history: %w", err)
	}

	if err := o.runBackups(ctx, backupPolicies, trigger); err != nil {
		err = fmt.Errorf("backup before update: %w", err)
		o.failHistory(historyRec, err.Error())
		return err
	}

	// Signal the agent to open a DataStream for the container update.
	o.updateHistoryStatus(historyRec, "pulling")

	streamID := channel.NewRequestID()
	signal := &agentpb.OpenDataStreamSignal{
		StreamId:   streamID,
		StreamType: agentpb.DataStreamType_DATA_STREAM_TYPE_CONTAINER_UPDATE,
		Params: &agentpb.OpenDataStreamSignal_ContainerUpdate{
			ContainerUpdate: &agentpb.ExecuteContainerUpdateRequest{
				ContainerId:  dockerContainerID,
				NewImage:     newImage,
				RegistryAuth: registryAuth,
			},
		},
	}

	streamCh, err := o.openUpdateStream(ctx, serverID, signal)
	if err != nil {
		o.failHistory(historyRec, fmt.Sprintf("signal data stream: %s", err))
		o.publishUpdateEvent(events.ContainerUpdateFailed, serverID, serverName, containerID, containerName, oldImage, newImage, err.Error())
		return fmt.Errorf("signal update stream: %w", err)
	}

	// Wait for the agent to open the DataStream.
	var stream agentpb.AgentDataStreamService_OpenDataStreamServer
	select {
	case <-ctx.Done():
		o.failHistory(historyRec, "timeout waiting for data stream")
		return fmt.Errorf("timeout waiting for data stream: %w", ctx.Err())
	case s, ok := <-streamCh:
		if !ok {
			o.failHistory(historyRec, "data stream channel closed")
			return fmt.Errorf("update data stream channel closed")
		}
		stream = s
	}

	// Consume progress stream from the agent.
	var lastStep string
	for {
		msg, recvErr := stream.Recv()
		if recvErr != nil {
			if lastStep == "" {
				o.failHistory(historyRec, fmt.Sprintf("stream error: %s", recvErr))
				o.publishUpdateEvent(events.ContainerUpdateFailed, serverID, serverName, containerID, containerName, oldImage, newImage, recvErr.Error())
				return fmt.Errorf("update stream: %w", recvErr)
			}
			break
		}

		if text := msg.GetText(); text != nil {
			line := text.GetLine()
			step := extractUpdateStep(line)
			if step != "" {
				lastStep = step
			}

			slog.Debug("update progress",
				"container", containerID,
				"step", lastStep,
				"line", line,
			)

			// Map agent steps to history status.
			switch lastStep {
			case "pulling":
				o.updateHistoryStatus(historyRec, "pulling")
			case "snapshot", "stopping", "creating", "starting", "replacing":
				o.updateHistoryStatus(historyRec, "replacing")
			case "verifying":
				o.updateHistoryStatus(historyRec, "verifying")
			case "done":
				o.completeHistory(historyRec, "success", o.resolveUpdatedDigest(ctx, oldImage, targetDigest))
				o.markUpdateApplied(containerID)
				o.publishUpdateEvent(events.ContainerUpdateCompleted, serverID, serverName, containerID, containerName, oldImage, newImage, "")
				return nil
			case "rolledback":
				o.completeHistory(historyRec, "rolledback", oldDigest)
				o.publishUpdateEvent(events.ContainerUpdateRolledback, serverID, serverName, containerID, containerName, oldImage, newImage, line)
				return fmt.Errorf("update rolled back: %s", line)
			case "failed":
				o.failHistory(historyRec, line)
				o.publishUpdateEvent(events.ContainerUpdateFailed, serverID, serverName, containerID, containerName, oldImage, newImage, line)
				return fmt.Errorf("update failed: %s", line)
			}
		}

		if complete := msg.GetComplete(); complete != nil {
			o.completeHistory(historyRec, "success", o.resolveUpdatedDigest(ctx, oldImage, targetDigest))
			o.markUpdateApplied(containerID)
			o.publishUpdateEvent(events.ContainerUpdateCompleted, serverID, serverName, containerID, containerName, oldImage, newImage, "")
			return nil
		}

		if errPayload := msg.GetError(); errPayload != nil {
			errMsg := errPayload.GetMessage()
			o.failHistory(historyRec, errMsg)
			o.publishUpdateEvent(events.ContainerUpdateFailed, serverID, serverName, containerID, containerName, oldImage, newImage, errMsg)
			return fmt.Errorf("update failed: %s", errMsg)
		}
	}

	// If stream ended cleanly without "done", treat as failure.
	if lastStep == "" {
		o.failHistory(historyRec, "update stream ended without result")
		return fmt.Errorf("update stream ended without result")
	}

	return nil
}

// RunCheckAndApply is the cron job entry point: check + auto-apply.
func (o *UpdateOrchestrator) RunCheckAndApply() {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	results, err := o.CheckForUpdates(ctx)
	if err != nil {
		slog.Error("update check failed", "error", err)
		return
	}

	updatesAvailable := 0
	for _, r := range results {
		if r.UpdateAvail {
			updatesAvailable++
		}
	}

	slog.Info("update check completed",
		"total_checked", len(results),
		"updates_available", updatesAvailable,
		"unknown_digest", countUnknownDigests(results),
	)

	if updatesAvailable > 0 {
		o.ApplyPendingUpdates(ctx)
	}
}

// ─── Helpers ────────────────────────────────────────────

func (o *UpdateOrchestrator) defaultOpenUpdateStream(ctx context.Context, serverID string, signal *agentpb.OpenDataStreamSignal) (<-chan agentpb.AgentDataStreamService_OpenDataStreamServer, error) {
	ch, ok := o.registry.Get(serverID)
	if !ok {
		return nil, fmt.Errorf("no active channel for server %s", serverID)
	}
	return ch.SignalOpenDataStream(ctx, signal)
}

func (o *UpdateOrchestrator) getHostSem(serverID string) chan struct{} {
	val, loaded := o.hostSem.LoadOrStore(serverID, make(chan struct{}, maxConcurrentPerHost))
	if !loaded {
		return val.(chan struct{})
	}
	return val.(chan struct{})
}

func updateSagaTimeoutFor(origin string, backupCount int) time.Duration {
	if origin != UpdateOriginAuto && backupCount == 0 {
		return 0
	}
	return updateSagaTimeout + time.Duration(backupCount)*backupOperationTimeout
}

func containerVolumeNames(container *core.Record) []string {
	raw := container.GetString("volumes")
	if raw == "" {
		return nil
	}

	var mounts []MountPoint
	if err := json.Unmarshal([]byte(raw), &mounts); err != nil {
		slog.Warn("parse container volumes for update backup failed", "container", container.Id, "error", err)
		return nil
	}

	names := make([]string, 0, len(mounts))
	for _, mount := range mounts {
		if mount.Type == "volume" && mount.Name != "" {
			names = append(names, mount.Name)
		}
	}
	return names
}

func (o *UpdateOrchestrator) matchedBackupPolicies(container *core.Record, serverID, origin string) ([]*core.Record, error) {
	filter := "container = {:id} && enabled = true && backup_before_update = true"
	if origin == UpdateOriginAuto {
		filter += " && mode = 'auto'"
	}

	updatePolicies, err := o.app.FindRecordsByFilter(
		constants.CollUpdatePolicies,
		filter,
		"", 1, 0,
		map[string]any{"id": container.Id},
	)
	if err != nil {
		return nil, fmt.Errorf("load update policy: %w", err)
	}
	if len(updatePolicies) == 0 {
		return nil, nil
	}
	if o.backups == nil {
		return nil, fmt.Errorf("backup runner is not configured")
	}

	volumeNames := containerVolumeNames(container)
	if len(volumeNames) == 0 {
		slog.Debug("update backup skipped: container has no volumes", "container", container.Id)
		return nil, nil
	}

	volumeSet := make(map[string]bool, len(volumeNames))
	for _, name := range volumeNames {
		volumeSet[name] = true
	}

	backupPolicies, err := o.app.FindRecordsByFilter(
		constants.CollBackupPolicies,
		"server = {:server} && enabled = true",
		"-updated", 0, 0,
		map[string]any{"server": serverID},
	)
	if err != nil {
		return nil, fmt.Errorf("load backup policies: %w", err)
	}

	covered := make(map[string]bool, len(volumeNames))
	matched := make([]*core.Record, 0, len(volumeNames))
	for _, policy := range backupPolicies {
		targetType := policy.GetString("target_type")
		if targetType != "" && targetType != "volume" {
			continue
		}
		volume := policy.GetString("volume")
		if !volumeSet[volume] || covered[volume] {
			continue
		}
		covered[volume] = true
		matched = append(matched, policy)
	}

	var uncovered []string
	for _, name := range volumeNames {
		if !covered[name] {
			uncovered = append(uncovered, name)
		}
	}
	if len(uncovered) > 0 {
		slog.Warn("update backup has no volume policy", "container", container.Id, "volumes", uncovered)
	}
	if len(matched) == 0 {
		return nil, nil
	}
	return matched, nil
}

func (o *UpdateOrchestrator) resolveUpdatedDigest(ctx context.Context, imageRef, fallback string) string {
	resolveCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer cancel()

	digest, err := o.digests.GetLatestDigest(resolveCtx, imageRef)
	if err != nil {
		slog.Warn("resolve updated digest failed", "image", imageRef, "error", err)
		return fallback
	}
	if digest == "" {
		return fallback
	}
	return digest
}

func (o *UpdateOrchestrator) runBackups(ctx context.Context, policies []*core.Record, trigger UpdateTrigger) error {
	for _, policy := range policies {
		recordID, err := o.backups.TriggerBackup(ctx, policy.Id, trigger.UserID, trigger.IP)
		if err != nil {
			return fmt.Errorf("policy %s (%s): %w", policy.Id, policy.GetString("volume"), err)
		}
		if err := o.waitBackupRecord(ctx, recordID); err != nil {
			return err
		}
	}
	return nil
}

func (o *UpdateOrchestrator) waitBackupRecord(ctx context.Context, recordID string) error {
	ticker := time.NewTicker(o.backupPollInterval)
	defer ticker.Stop()

	for {
		rec, err := o.app.FindRecordById(constants.CollBackupRecords, recordID)
		if err != nil {
			return fmt.Errorf("backup record %s: %w", recordID, err)
		}
		switch rec.GetString("status") {
		case "success":
			return nil
		case "failed":
			return fmt.Errorf("backup %s failed: %s", recordID, rec.GetString("error"))
		}

		select {
		case <-ctx.Done():
			return fmt.Errorf("backup %s did not finish: %w", recordID, ctx.Err())
		case <-ticker.C:
		}
	}
}

func (o *UpdateOrchestrator) resolveServerName(serverID string) string {
	rec, err := o.app.FindRecordById(constants.CollServers, serverID)
	if err != nil {
		return ""
	}
	return rec.GetString("hostname")
}

func (o *UpdateOrchestrator) createHistoryRecord(container *core.Record, serverID, origin string) (*core.Record, error) {
	col, err := o.app.FindCachedCollectionByNameOrId(constants.CollUpdateHistory)
	if err != nil {
		return nil, err
	}

	image := container.GetString("image")
	rec := core.NewRecord(col)
	rec.Set("container", container.Id)
	rec.Set("server", serverID)
	rec.Set("old_image", image)
	rec.Set("new_image", image)
	rec.Set("old_digest", container.GetString("running_digest"))
	rec.Set("origin", origin)
	rec.Set("status", "pending")
	rec.Set("started_at", time.Now().UTC())

	if err := o.app.Save(rec); err != nil {
		return nil, err
	}
	return rec, nil
}

func (o *UpdateOrchestrator) updateHistoryStatus(rec *core.Record, status string) {
	rec.Set("status", status)
	if err := o.app.Save(rec); err != nil {
		slog.Error("update history status failed", "id", rec.Id, "status", status, "error", err)
	}
}

func (o *UpdateOrchestrator) completeHistory(rec *core.Record, status, newDigest string) {
	rec.Set("status", status)
	if newDigest != "" {
		rec.Set("new_digest", newDigest)
	}
	rec.Set("completed_at", time.Now().UTC())
	if err := o.app.Save(rec); err != nil {
		slog.Error("complete history failed", "id", rec.Id, "status", status, "error", err)
	}
}

func (o *UpdateOrchestrator) markUpdateApplied(containerID string) {
	rec, err := o.app.FindRecordById(constants.CollContainers, containerID)
	if err != nil {
		slog.Debug("container record missing after update", "container", containerID, "error", err)
		return
	}
	rec.Set("update_available", false)
	if err := o.app.Save(rec); err != nil {
		slog.Error("clear update_available failed", "container", containerID, "error", err)
	}
}

func (o *UpdateOrchestrator) failHistory(rec *core.Record, errMsg string) {
	rec.Set("status", "failed")
	rec.Set("error", errMsg)
	rec.Set("completed_at", time.Now().UTC())
	if err := o.app.Save(rec); err != nil {
		slog.Error("fail history failed", "id", rec.Id, "error", err)
	}
}

func (o *UpdateOrchestrator) publishUpdateEvent(
	eventType events.EventType,
	serverID, serverName, containerID, containerName, oldImage, newImage, errMsg string,
) {
	if o.bus == nil {
		return
	}

	details := map[string]any{
		"old_image": oldImage,
		"new_image": newImage,
	}
	if errMsg != "" {
		details["error"] = errMsg
	}

	o.bus.Publish(events.Event{
		Type:          eventType,
		Severity:      events.SeverityFor(eventType),
		ServerID:      serverID,
		ServerName:    serverName,
		ContainerID:   containerID,
		ContainerName: containerName,
		Details:       details,
		Timestamp:     time.Now().UTC(),
	})
}

// extractUpdateStep parses the step name from a DataStreamText line
// in the format "[step] message (progress%)".
func extractUpdateStep(line string) string {
	if len(line) > 2 && line[0] == '[' {
		if idx := strings.IndexByte(line, ']'); idx > 0 {
			return line[1:idx]
		}
	}
	return ""
}
