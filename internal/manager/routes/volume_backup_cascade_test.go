package routes

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

type agentReply func(*agentpb.ChannelCommand) *agentpb.ChannelCommandResult

type scriptedCommandStream struct {
	*imagePullCommandStream
	agent *channel.AgentChannel
	reply agentReply
}

func (s *scriptedCommandStream) Send(msg *agentpb.OpenChannelResponse) error {
	if err := s.imagePullCommandStream.Send(msg); err != nil {
		return err
	}
	if cmd := msg.GetCommand(); cmd != nil && s.reply != nil {
		result := s.reply(cmd)
		if result == nil {
			return errors.New("stream broken")
		}
		result.RequestId = cmd.GetRequestId()
		go s.agent.DeliverCommandResult(result)
	}
	return nil
}

func (s *scriptedCommandStream) commands() []*agentpb.ChannelCommand {
	s.mu.Lock()
	defer s.mu.Unlock()

	var commands []*agentpb.ChannelCommand
	for _, msg := range s.sent {
		if cmd := msg.GetCommand(); cmd != nil {
			commands = append(commands, cmd)
		}
	}
	return commands
}

func connectScriptedAgent(t *testing.T, registry *channel.Registry, serverID string, reply agentReply) *scriptedCommandStream {
	t.Helper()

	stream := &scriptedCommandStream{
		imagePullCommandStream: &imagePullCommandStream{ctx: context.Background()},
		reply:                  reply,
	}
	stream.agent = channel.NewAgentChannel(serverID, stream)
	registry.Register(serverID, stream.agent)
	t.Cleanup(func() { registry.Unregister(serverID) })
	return stream
}

func removalReply(containerRemoved, volumeRemoved bool) agentReply {
	return func(cmd *agentpb.ChannelCommand) *agentpb.ChannelCommandResult {
		if cmd.GetRemoveVolume() != nil {
			resp := &agentpb.RemoveVolumeResponse{Success: volumeRemoved}
			if !volumeRemoved {
				resp.Error = "volume is in use"
			}
			return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_RemoveVolume{RemoveVolume: resp}}
		}
		resp := &agentpb.ExecuteCommandResponse{Success: containerRemoved}
		if !containerRemoved {
			resp.Error = "container is running"
		}
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_ExecuteCommand{ExecuteCommand: resp}}
	}
}

type backupCascadeFixture struct {
	*readGuardFixture
	mux       http.Handler
	registry  *channel.Registry
	agent     *scriptedCommandStream
	backupSvc *services.BackupService
	serverID  string
	policy    *core.Record
	recordID  string
}

func newBackupCascadeFixture(t *testing.T, reply agentReply) *backupCascadeFixture {
	t.Helper()

	base := newReadGuardFixture(t, []string{
		constants.CapContainersView, constants.CapContainersManage,
		constants.CapVolumesView, constants.CapVolumesManage,
	})
	app := base.app
	serverID := base.volume.GetString("server")

	policy := core.NewRecord(mustCollection(t, app, constants.CollBackupPolicies))
	policy.Set("server", serverID)
	policy.Set("volume", base.volume.GetString("name"))
	policy.Set("target_type", "volume")
	policy.Set("schedule", "0 3 * * *")
	policy.Set("s3_bucket", "bucket-a")
	policy.Set("enabled", true)
	require.NoError(t, app.Save(policy))

	backupStore := store.NewBackupStore(app)
	recordID, err := backupStore.CreateBackupRecord(policy.Id, base.volume.GetString("name"), serverID)
	require.NoError(t, err)
	require.NoError(t, backupStore.MarkBackupSuccess(recordID, "k/backup-1", 10, "sum"))

	registry := channel.NewRegistry(app, events.NewBus())
	auditStore := store.NewAuditStore(app)
	volumeSvc := services.NewVolumeService(app, auditStore, registry, nil)
	cascadeSvc := services.NewCascadeService(app, auditStore, volumeSvc)
	containerSvc := services.NewContainerService(app, services.NewRegistryCommandDispatcher(registry), auditStore)
	backupSvc := services.NewBackupService(app, backupStore, auditStore, registry, events.NewBus())
	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))

	router, err := apis.NewRouter(app)
	require.NoError(t, err)
	serve := &core.ServeEvent{App: app, Router: router}
	require.NoError(t, app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterVolumeRoutes(e, volumeSvc, cascadeSvc, rbac)
		RegisterContainerRoutes(e, containerSvc, cascadeSvc, rbac)
		RegisterCascadeRoutes(e, cascadeSvc, rbac)
		return e.Next()
	}))
	mux, err := router.BuildMux()
	require.NoError(t, err)

	return &backupCascadeFixture{
		readGuardFixture: base,
		mux:              mux,
		registry:         registry,
		agent:            connectScriptedAgent(t, registry, serverID, reply),
		backupSvc:        backupSvc,
		serverID:         serverID,
		policy:           policy,
		recordID:         recordID,
	}
}

func (f *backupCascadeFixture) request(method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Authorization", f.token)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	f.mux.ServeHTTP(rec, req)
	return rec
}

func (f *backupCascadeFixture) closedRequest(method, path, body string) *httptest.ResponseRecorder {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	req := httptest.NewRequest(method, path, strings.NewReader(body)).WithContext(ctx)
	req.Header.Set("Authorization", f.token)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	f.mux.ServeHTTP(rec, req)
	return rec
}

func (f *backupCascadeFixture) exists(collection, id string) bool {
	_, err := f.app.FindRecordById(collection, id)
	return err == nil
}

func (f *backupCascadeFixture) seedContainerUsingVolume(t *testing.T) (*core.Record, *core.Record) {
	t.Helper()

	container := core.NewRecord(mustCollection(t, f.app, constants.CollContainers))
	container.Set("server", f.serverID)
	container.Set("container_id", "abc123abc123")
	container.Set("name", "web")
	container.Set("image", "nginx:1.27")
	container.Set("status", "running")
	container.Set("volumes", []map[string]any{{"Type": "volume", "Name": f.volume.GetString("name")}})
	require.NoError(t, f.app.Save(container))

	alert := core.NewRecord(mustCollection(t, f.app, constants.CollAlertRules))
	alert.Set("name", "web-cpu")
	alert.Set("rule_type", "metric")
	alert.Set("metric", "cpu_percent")
	alert.Set("operator", "gt")
	alert.Set("threshold", 90)
	alert.Set("target_type", "container")
	alert.Set("target_id", container.Id)
	require.NoError(t, f.app.Save(alert))

	return container, alert
}

const removeContainerWithEverything = `{"cascade_options":{"remove_alerts":true,"remove_volumes":true,"remove_backups":true}}`

func TestVolumeCascadePreviewCountsBackupsByName(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))

	res := f.request(http.MethodGet, "/api/dk/volumes/"+f.volume.Id+"/cascade-preview", "")

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	var preview services.VolumeCascadePreview
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &preview))
	require.Equal(t, int64(1), preview.Impact.BackupPolicies.Deletable)
	require.Equal(t, int64(1), preview.Impact.BackupRecords.Deletable)
}

func TestContainerCascadePreviewCountsVolumePoliciesByName(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))
	container, _ := f.seedContainerUsingVolume(t)

	res := f.request(http.MethodGet, "/api/dk/containers/"+container.Id+"/cascade-preview", "")

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	var preview services.ContainerCascadePreview
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &preview))
	require.Equal(t, int64(1), preview.Impact.BackupPolicies.Deletable)
}

func TestVolumeRemovalKeepsDetachedRecords(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))

	res := f.request(http.MethodDelete, "/api/dk/volumes/"+f.volume.Id, `{"cascade_options":{"keep_backup_records":true}}`)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.False(t, f.exists(constants.CollBackupPolicies, f.policy.Id))
	record, err := f.app.FindRecordById(constants.CollBackupRecords, f.recordID)
	require.NoError(t, err)
	require.Empty(t, record.GetString("policy"))
	require.Equal(t, "bucket-a", record.GetString("s3_bucket"))
}

func TestVolumeRemovalKeepsThePolicyWhenARecordCannotBeDetached(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))
	f.app.OnRecordUpdate(constants.CollBackupRecords).BindFunc(func(*core.RecordEvent) error {
		return errors.New("disk full")
	})

	res := f.request(http.MethodDelete, "/api/dk/volumes/"+f.volume.Id, `{"cascade_options":{"keep_backup_records":true}}`)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.True(t, f.exists(constants.CollBackupPolicies, f.policy.Id))
	record, err := f.app.FindRecordById(constants.CollBackupRecords, f.recordID)
	require.NoError(t, err)
	require.Equal(t, f.policy.Id, record.GetString("policy"))
}

func TestContainerRemovalSurvivesAClosedRequest(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))
	container, alert := f.seedContainerUsingVolume(t)

	res := f.closedRequest(http.MethodPost, "/api/dk/containers/"+container.Id+"/remove", removeContainerWithEverything)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.False(t, f.exists(constants.CollAlertRules, alert.Id))
}

func TestVolumeRemovalDeletesBackupsWhenNotKept(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))

	res := f.request(http.MethodDelete, "/api/dk/volumes/"+f.volume.Id, `{"cascade_options":{"keep_backup_records":false}}`)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.False(t, f.exists(constants.CollBackupPolicies, f.policy.Id))
	require.False(t, f.exists(constants.CollBackupRecords, f.recordID))
}

func TestVolumeRemovalFailureKeepsBackups(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, false))

	res := f.request(http.MethodDelete, "/api/dk/volumes/"+f.volume.Id, `{"cascade_options":{"keep_backup_records":false}}`)

	require.Equal(t, http.StatusBadGateway, res.Code, res.Body.String())
	require.True(t, f.exists(constants.CollBackupPolicies, f.policy.Id))
	record, err := f.app.FindRecordById(constants.CollBackupRecords, f.recordID)
	require.NoError(t, err)
	require.Equal(t, f.policy.Id, record.GetString("policy"))
}

func TestContainerRemovalCleansVolumeAndBackups(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))
	container, alert := f.seedContainerUsingVolume(t)

	res := f.request(http.MethodPost, "/api/dk/containers/"+container.Id+"/remove", removeContainerWithEverything)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.False(t, f.exists(constants.CollContainers, container.Id))
	require.False(t, f.exists(constants.CollAlertRules, alert.Id))
	require.False(t, f.exists(constants.CollVolumes, f.volume.Id))
	require.False(t, f.exists(constants.CollBackupPolicies, f.policy.Id))
	require.False(t, f.exists(constants.CollBackupRecords, f.recordID))
}

func TestContainerRemovalFailureDeletesNothing(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(false, true))
	container, alert := f.seedContainerUsingVolume(t)

	res := f.request(http.MethodPost, "/api/dk/containers/"+container.Id+"/remove", removeContainerWithEverything)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.True(t, f.exists(constants.CollContainers, container.Id))
	require.True(t, f.exists(constants.CollAlertRules, alert.Id))
	require.True(t, f.exists(constants.CollVolumes, f.volume.Id))
	require.True(t, f.exists(constants.CollBackupPolicies, f.policy.Id))
	require.True(t, f.exists(constants.CollBackupRecords, f.recordID))
	for _, cmd := range f.agent.commands() {
		require.Nil(t, cmd.GetRemoveVolume())
	}
}

func TestContainerRemovalKeepsRefusedVolumeAndItsBackups(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, false))
	container, _ := f.seedContainerUsingVolume(t)

	res := f.request(http.MethodPost, "/api/dk/containers/"+container.Id+"/remove", removeContainerWithEverything)

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.False(t, f.exists(constants.CollContainers, container.Id))
	require.True(t, f.exists(constants.CollVolumes, f.volume.Id))
	require.True(t, f.exists(constants.CollBackupPolicies, f.policy.Id))
	require.True(t, f.exists(constants.CollBackupRecords, f.recordID))
}

func TestRestoreDetachedRecordUsesStoredBucket(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))
	for key, value := range map[string]string{"s3_endpoint": "s3.local:9000", "s3_access_key": "a", "s3_secret_key": "b"} {
		setting := core.NewRecord(mustCollection(t, f.app, constants.CollSettings))
		setting.Set("key", key)
		setting.Set("value", value)
		require.NoError(t, f.app.Save(setting))
	}
	name := f.volume.GetString("name")
	res := f.request(http.MethodDelete, "/api/dk/volumes/"+f.volume.Id, `{"cascade_options":{"keep_backup_records":true}}`)
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	recreated := core.NewRecord(mustCollection(t, f.app, constants.CollVolumes))
	recreated.Set("server", f.serverID)
	recreated.Set("name", name)
	require.NoError(t, f.app.Save(recreated))

	require.NoError(t, f.backupSvc.TriggerRestore(context.Background(), f.recordID, "user", "127.0.0.1"))

	require.Eventually(t, func() bool { return len(f.agent.signals()) == 1 }, 5*time.Second, 20*time.Millisecond)
	signal := f.agent.signals()[0]
	require.Equal(t, "bucket-a", signal.GetRestoreVolume().GetS3().GetBucket())
	require.True(t, f.agent.agent.DeliverDataStream(signal.GetStreamId(), &imagePullDataStream{msgs: []*agentpb.OpenDataStreamRequest{{
		StreamId: signal.GetStreamId(),
		Payload:  &agentpb.OpenDataStreamRequest_Complete{Complete: &agentpb.DataStreamComplete{}},
	}}}))
	require.Eventually(t, func() bool {
		record, err := f.app.FindRecordById(constants.CollBackupRecords, f.recordID)
		if err != nil {
			return false
		}
		var progress map[string]any
		return record.UnmarshalJSONField("progress", &progress) == nil && progress["status"] == "done"
	}, 5*time.Second, 20*time.Millisecond)
}

func TestVolumeRemovalReportsACascadeItCannotPrepare(t *testing.T) {
	f := newBackupCascadeFixture(t, removalReply(true, true))
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })

	f.request(http.MethodDelete, "/api/dk/volumes/missing", `{"cascade_options":{"keep_backup_records":false}}`)

	require.Contains(t, logs.String(), "volume cascade skipped")
}
