package services

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

// ComposeService handles compose stack operations, managing PocketBase records
// and dispatching compose commands to agents via the channel registry.
type ComposeService struct {
	app      core.App
	audit    *store.AuditStore
	registry *channel.Registry
}

// NewComposeService creates a ComposeService.
func NewComposeService(app core.App, audit *store.AuditStore, registry *channel.Registry) *ComposeService {
	return &ComposeService{app: app, audit: audit, registry: registry}
}

// StackInfo holds resolved stack/server information for agent operations.
type StackInfo struct {
	ServerID    string
	StackName   string
	WorkingDir  string
	Files       []string
	YAMLContent string
}

func (i *StackInfo) Request() *agentpb.ComposeRequest {
	return &agentpb.ComposeRequest{
		ProjectName: i.StackName,
		WorkingDir:  i.WorkingDir,
		Files:       i.Files,
		YamlContent: i.YAMLContent,
	}
}

// CreateStack creates a new compose_stacks record in PocketBase.
func (s *ComposeService) CreateStack(serverID, name, yamlContent string) (*core.Record, error) {
	if err := s.resolveServer(serverID); err != nil {
		return nil, err
	}

	collection, err := s.app.FindCollectionByNameOrId(constants.CollComposeStacks)
	if err != nil {
		return nil, fmt.Errorf("find compose_stacks collection: %w", err)
	}

	record := core.NewRecord(collection)
	record.Set("server", serverID)
	record.Set("name", name)
	record.Set("yaml_content", yamlContent)
	record.Set("status", "stopped")
	record.Set("services_count", 0)

	if err := s.app.Save(record); err != nil {
		return nil, fmt.Errorf("save compose stack: %w", err)
	}

	return record, nil
}

// UpdateStack updates the YAML content of an existing compose stack.
func (s *ComposeService) UpdateStack(stackID, yamlContent string) (*core.Record, error) {
	record, err := s.app.FindRecordById(constants.CollComposeStacks, stackID)
	if err != nil {
		return nil, fmt.Errorf("stack not found")
	}

	record.Set("yaml_content", yamlContent)
	record.Set("updated", time.Now().UTC())

	if err := s.app.Save(record); err != nil {
		return nil, fmt.Errorf("update compose stack: %w", err)
	}

	return record, nil
}

// ResolveStack finds a compose stack record and its server info.
func (s *ComposeService) ResolveStack(stackID string) (*core.Record, *StackInfo, error) {
	record, err := s.app.FindRecordById(constants.CollComposeStacks, stackID)
	if err != nil {
		return nil, nil, fmt.Errorf("stack not found")
	}

	serverID := record.GetString("server")
	if err := s.resolveServer(serverID); err != nil {
		return nil, nil, err
	}

	info := &StackInfo{
		ServerID:  serverID,
		StackName: record.GetString("name"),
	}
	if record.GetString("source") == "imported" {
		info.WorkingDir, info.Files = s.importedComposeLocation(record.Id)
	} else {
		info.YAMLContent = record.GetString("yaml_content")
	}

	return record, info, nil
}

func (s *ComposeService) importedComposeLocation(stackID string) (string, []string) {
	containers, err := s.app.FindRecordsByFilter(
		constants.CollContainers,
		"compose_stack = {:sid}",
		"-updated", 1, 0,
		map[string]any{"sid": stackID},
	)
	if err != nil {
		slog.Warn("resolve imported compose location", "stack", stackID, "error", err)
		return "", nil
	}
	if len(containers) == 0 {
		return "", nil
	}
	return composeLocationFromLabels(containers[0].GetString("labels"))
}

func composeLocationFromLabels(raw string) (string, []string) {
	if raw == "" {
		return "", nil
	}
	var labels map[string]string
	if err := json.Unmarshal([]byte(raw), &labels); err != nil {
		return "", nil
	}
	files := []string(nil)
	if configFiles := labels["com.docker.compose.project.config_files"]; configFiles != "" {
		files = strings.Split(configFiles, ",")
	}
	return labels["com.docker.compose.project.working_dir"], files
}

// DeleteStack removes a compose stack from PocketBase after running compose down.
func (s *ComposeService) DeleteStack(ctx context.Context, stackID, userID, ip string) error {
	record, info, err := s.ResolveStack(stackID)
	if err != nil {
		return err
	}

	// Run compose down synchronously on agent.
	if downErr := s.runComposeDown(ctx, info); downErr != nil {
		slog.Warn("compose down failed during delete, proceeding", "error", downErr)
	}

	// Delete PocketBase record.
	if err := s.app.Delete(record); err != nil {
		return fmt.Errorf("delete compose stack: %w", err)
	}

	s.audit.Log("compose.delete", userID, "compose_stack", stackID, ip, map[string]any{
		"stack_name": info.StackName,
		"server_id":  info.ServerID,
	})

	return nil
}

// MarkStackStatus updates the status field of a compose stack.
func (s *ComposeService) MarkStackStatus(stackID, status string, servicesCount int) {
	record, err := s.app.FindRecordById(constants.CollComposeStacks, stackID)
	if err != nil {
		return
	}
	record.Set("status", status)
	record.Set("services_count", servicesCount)
	if status == "running" {
		record.Set("deployed_at", time.Now().UTC())
	}
	if saveErr := s.app.Save(record); saveErr != nil {
		slog.Warn("failed to update compose stack status", "error", saveErr)
	}
}

const (
	StackImportImported = "imported"
	StackImportSkipped  = "skipped"
	StackImportFailed   = "failed"
)

type StackImportResult struct {
	ID            string   `json:"id,omitempty"`
	Name          string   `json:"name"`
	Status        string   `json:"status"`
	ServicesCount int      `json:"services_count"`
	Services      []string `json:"services"`
	Error         string   `json:"error,omitempty"`
}

// ImportStacks scans containers for a server and imports compose stacks
// based on Docker Compose labels.
func (s *ComposeService) ImportStacks(serverID string) ([]StackImportResult, error) {
	// Validate server exists and is online.
	if err := s.resolveServer(serverID); err != nil {
		return nil, err
	}

	ch, ok := s.registry.Get(serverID)
	if !ok {
		return nil, ErrServerOffline
	}

	// Fetch all containers for this server.
	containers, err := s.app.FindRecordsByFilter(
		constants.CollContainers,
		"server = {:sid}",
		"", 0, 0,
		map[string]any{"sid": serverID},
	)
	if err != nil {
		return nil, fmt.Errorf("fetch containers: %w", err)
	}

	// Group containers by compose project label, extracting compose metadata from labels.
	type svcInfo struct {
		recordID string
		service  string
	}
	type projectInfo struct {
		svcs       []svcInfo
		workingDir string
		files      []string
	}
	projects := make(map[string]*projectInfo)
	for _, c := range containers {
		project := c.GetString("compose_project")
		service := c.GetString("compose_service")
		if project == "" {
			continue
		}
		pi, ok := projects[project]
		if !ok {
			pi = &projectInfo{}
			pi.workingDir, pi.files = composeLocationFromLabels(c.GetString("labels"))
			projects[project] = pi
		}
		pi.svcs = append(pi.svcs, svcInfo{
			recordID: c.Id,
			service:  service,
		})
	}

	if len(projects) == 0 {
		return []StackImportResult{}, nil
	}

	stackCol, err := s.app.FindCollectionByNameOrId(constants.CollComposeStacks)
	if err != nil {
		return nil, fmt.Errorf("find compose_stacks collection: %w", err)
	}

	names := make([]string, 0, len(projects))
	for name := range projects {
		names = append(names, name)
	}
	sort.Strings(names)

	results := make([]StackImportResult, 0, len(names))
	for _, projectName := range names {
		pi := projects[projectName]
		result := StackImportResult{
			Name:          projectName,
			ServicesCount: len(pi.svcs),
			Services:      make([]string, 0, len(pi.svcs)),
		}
		for _, si := range pi.svcs {
			result.Services = append(result.Services, si.service)
		}

		existing, _ := s.app.FindRecordsByFilter(
			constants.CollComposeStacks,
			"server = {:sid} && name = {:name}",
			"", 1, 0,
			map[string]any{"sid": serverID, "name": projectName},
		)

		if len(existing) > 0 && existing[0].GetString("source") != StackImportImported {
			result.ID = existing[0].Id
			result.Status = StackImportSkipped
			results = append(results, result)
			continue
		}

		var rec *core.Record
		if len(existing) > 0 {
			rec = existing[0]
		} else {
			rec = core.NewRecord(stackCol)
			rec.Set("server", serverID)
			rec.Set("name", projectName)
			rec.Set("status", "running")
		}
		result.ID = rec.Id
		rec.Set("source", StackImportImported)
		rec.Set("services_count", len(pi.svcs))

		config, configErr := fetchComposeConfig(ch, projectName, pi.workingDir, pi.files)
		if configErr != nil {
			result.Error = configErr.Error()
		} else {
			rec.Set("yaml_content", config)
		}

		if err := s.app.Save(rec); err != nil {
			result.Status = StackImportFailed
			result.Error = fmt.Sprintf("save compose stack: %v", err)
			results = append(results, result)
			continue
		}
		result.ID = rec.Id

		for _, si := range pi.svcs {
			cRec, findErr := s.app.FindRecordById(constants.CollContainers, si.recordID)
			if findErr != nil {
				continue
			}
			if cRec.GetString("compose_stack") != rec.Id {
				cRec.Set("compose_stack", rec.Id)
				if saveErr := s.app.Save(cRec); saveErr != nil {
					slog.Warn("import stack: link container failed", "container", si.recordID, "error", saveErr)
				}
			}
		}

		if result.Error != "" {
			result.Status = StackImportFailed
		} else {
			result.Status = StackImportImported
		}
		results = append(results, result)
	}

	return results, nil
}

func fetchComposeConfig(ch *channel.AgentChannel, projectName, workingDir string, files []string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), commandTimeout)
	defer cancel()

	result, err := ch.SendCommand(ctx, &agentpb.ChannelCommand{
		RequestId: channel.NewRequestID(),
		Priority:  2,
		Command: &agentpb.ChannelCommand_ComposeConfig{ComposeConfig: &agentpb.ComposeConfigRequest{
			ProjectName: projectName,
			WorkingDir:  workingDir,
			Files:       files,
		}},
	})
	if err != nil {
		return "", fmt.Errorf("compose config: %w", err)
	}
	if errPayload := result.GetError(); errPayload != nil {
		return "", fmt.Errorf("compose config: %s", errPayload.GetMessage())
	}
	configResp := result.GetComposeConfig()
	if configResp == nil || configResp.GetYamlContent() == "" {
		return "", fmt.Errorf("compose config returned no yaml")
	}
	return configResp.GetYamlContent(), nil
}

func (s *ComposeService) resolveServer(serverID string) error {
	server, err := s.app.FindRecordById(constants.CollServers, serverID)
	if err != nil {
		return ErrServerNotFound
	}
	if server.GetString("status") != "online" {
		return ErrServerOffline
	}
	return nil
}

// runComposeDown executes compose down on the agent via DataStream.
func (s *ComposeService) runComposeDown(ctx context.Context, info *StackInfo) error {
	ch, ok := s.registry.Get(info.ServerID)
	if !ok {
		return fmt.Errorf("no active channel for server %s", info.ServerID)
	}

	streamID := channel.NewRequestID()
	signal := &agentpb.OpenDataStreamSignal{
		StreamId:   streamID,
		StreamType: agentpb.DataStreamType_DATA_STREAM_TYPE_COMPOSE_DOWN,
		Params:     &agentpb.OpenDataStreamSignal_ComposeDown{ComposeDown: info.Request()},
	}

	streamCh, err := ch.SignalOpenDataStream(ctx, signal)
	if err != nil {
		return fmt.Errorf("signal compose down: %w", err)
	}

	// Wait for the DataStream to arrive.
	select {
	case <-ctx.Done():
		return ctx.Err()
	case stream, ok := <-streamCh:
		if !ok {
			return fmt.Errorf("data stream channel closed")
		}
		// Drain the stream.
		for {
			msg, recvErr := stream.Recv()
			if recvErr != nil {
				break
			}
			if complete := msg.GetComplete(); complete != nil {
				if complete.GetExitCode() != 0 {
					return fmt.Errorf("compose down exited with code %d", complete.GetExitCode())
				}
				break
			}
			if errPayload := msg.GetError(); errPayload != nil {
				return fmt.Errorf("compose down error: %s", errPayload.GetMessage())
			}
		}
	}

	return nil
}
