package services

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"sync"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/metadata"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func TestRecordStringListReadsJSONField(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	collection := core.NewBaseCollection("json_list_records")
	collection.Fields.Add(
		&core.JSONField{Name: "paths"},
		&core.JSONField{Name: "exclude"},
	)
	require.NoError(t, app.Save(collection))

	record := core.NewRecord(collection)
	record.Set("paths", []string{"/etc/nginx"})
	record.Set("exclude", []string{"*.log"})
	require.NoError(t, app.Save(record))

	reloaded, err := app.FindRecordById(collection.Id, record.Id)
	require.NoError(t, err)
	require.Equal(t, []string{"/etc/nginx"}, recordStringList(reloaded, "paths"))
	require.Equal(t, []string{"*.log"}, recordStringList(reloaded, "exclude"))
}

func TestGetS3SettingsNormalizesEndpoint(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	settings, err := app.FindCollectionByNameOrId("settings")
	if err != nil {
		settings = core.NewBaseCollection("settings")
		settings.Fields.Add(&core.TextField{Name: "key"}, &core.JSONField{Name: "value"})
		require.NoError(t, app.Save(settings))
	}

	values := map[string]string{
		"s3_endpoint":   "http://172.17.0.1:9000",
		"s3_access_key": "access",
		"s3_secret_key": "secret",
		"s3_region":     "us-east-1",
		"s3_use_ssl":    "true",
	}
	for key, value := range values {
		record := core.NewRecord(settings)
		record.Set("key", key)
		record.Set("value", value)
		require.NoError(t, app.Save(record))
	}

	service := &BackupService{app: app}
	config, err := service.getS3Settings()
	require.NoError(t, err)
	require.Equal(t, "172.17.0.1:9000", config.Endpoint)
	require.False(t, config.UseSSL)
}

func TestValidateBackupPolicy(t *testing.T) {
	require.NoError(t, ValidateBackupPolicy("volume", "data", "", "", nil))
	require.NoError(t, ValidateBackupPolicy("host_app", "", "systemd", "nginx.service", []string{"/etc/nginx", "/var/www"}))

	require.ErrorIs(t, ValidateBackupPolicy("host_app", "", "systemd", "nginx.service", nil), ErrInvalidBackupTarget)
	require.ErrorIs(t, ValidateBackupPolicy("host_app", "", "", "nginx", []string{"/etc/nginx"}), ErrInvalidBackupTarget)
	require.ErrorIs(t, ValidateBackupPolicy("host_app", "", "systemd", "nginx", []string{"../etc"}), ErrInvalidBackupTarget)
	require.ErrorIs(t, ValidateBackupPolicy("host_app", "", "systemd", "nginx", []string{"/etc/shadow"}), ErrInvalidBackupTarget)
	require.ErrorIs(t, ValidateBackupPolicy("volume", "", "", "", nil), ErrInvalidBackupTarget)
	require.ErrorIs(t, ValidateBackupPolicy("bogus", "", "", "", nil), ErrInvalidBackupTarget)
}

func TestTriggerBackupScopesKeyToServerAndRecord(t *testing.T) {
	app := newBackupTestApp(t)
	saveS3Settings(t, app, newBackupS3Stub(t))

	serverA := createOnlineServer(t, app, "server-a")
	serverB := createOnlineServer(t, app, "server-b")
	createVolume(t, app, serverA.Id, "postgres_data", "/var/lib/docker/volumes/postgres_data/_data")
	createVolume(t, app, serverB.Id, "postgres_data", "/var/lib/docker/volumes/postgres_data/_data")
	policyA := createVolumePolicy(t, app, serverA.Id, "postgres_data", "dockeeper-backups/")
	policyB := createVolumePolicy(t, app, serverB.Id, "postgres_data", "dockeeper-backups/")

	registry := channel.NewRegistry(app, nil)
	registerBackupAgent(t, registry, serverA.Id)
	registerBackupAgent(t, registry, serverB.Id)

	service := NewBackupService(app, store.NewBackupStore(app), store.NewAuditStore(app), registry, nil)

	recordA, err := service.TriggerBackup(context.Background(), policyA.Id, "user-a", "127.0.0.1")
	require.NoError(t, err)
	recordB, err := service.TriggerBackup(context.Background(), policyB.Id, "user-b", "127.0.0.1")
	require.NoError(t, err)

	keyA := waitBackupKey(t, app, recordA)
	keyB := waitBackupKey(t, app, recordB)

	require.NotEqual(t, keyA, keyB)
	require.Regexp(t, `^`+regexp.QuoteMeta("dockeeper-backups/"+serverA.Id+"/postgres_data/")+`\d{8}-\d{6}-`+regexp.QuoteMeta(recordA)+`\.tar\.gz$`, keyA)
	require.Regexp(t, `^`+regexp.QuoteMeta("dockeeper-backups/"+serverB.Id+"/postgres_data/")+`\d{8}-\d{6}-`+regexp.QuoteMeta(recordB)+`\.tar\.gz$`, keyB)
}

func TestTriggerRestoreUsesRecordedKey(t *testing.T) {
	app := newBackupTestApp(t)
	saveS3Settings(t, app, newBackupS3Stub(t))

	server := createOnlineServer(t, app, "server-a")
	createVolume(t, app, server.Id, "postgres_data", "/var/lib/docker/volumes/postgres_data/_data")
	policy := createVolumePolicy(t, app, server.Id, "postgres_data", "changed-prefix/")
	oldKey := "dockeeper-backups/postgres_data/20250101-000000.tar.gz"
	recordID := saveTestRecord(t, app, "backup_records", map[string]any{
		"policy":       policy.Id,
		"volume_name":  "postgres_data",
		"server":       server.Id,
		"target_type":  "volume",
		"target_label": "postgres_data",
		"status":       "success",
		"s3_key":       oldKey,
		"started_at":   "2025-01-02 03:04:05.000Z",
		"completed_at": "2025-01-02 03:05:00.000Z",
	}).Id

	registry := channel.NewRegistry(app, nil)
	stream := registerBackupAgent(t, registry, server.Id)
	service := NewBackupService(app, store.NewBackupStore(app), store.NewAuditStore(app), registry, nil)

	require.NoError(t, service.TriggerRestore(context.Background(), recordID, "user-a", "127.0.0.1"))

	signal := waitForDataStreamSignal(t, stream)
	restore := signal.GetRestoreVolume()
	require.NotNil(t, restore)
	require.Equal(t, oldKey, restore.GetS3().GetKey())

	require.Eventually(t, func() bool {
		record, findErr := app.FindRecordById("backup_records", recordID)
		if findErr != nil {
			return false
		}
		var progress map[string]any
		return record.UnmarshalJSONField("progress", &progress) == nil && progress["status"] == "done"
	}, 5*time.Second, 20*time.Millisecond)

	reloaded, err := app.FindRecordById("backup_records", recordID)
	require.NoError(t, err)
	require.Equal(t, oldKey, reloaded.GetString("s3_key"))
}

func TestTriggerBackupPersistsProgress(t *testing.T) {
	app := newBackupTestApp(t)
	saveS3Settings(t, app, newBackupS3Stub(t))

	server := createOnlineServer(t, app, "server-a")
	createVolume(t, app, server.Id, "postgres_data", "/var/lib/docker/volumes/postgres_data/_data")
	policy := createVolumePolicy(t, app, server.Id, "postgres_data", "dockeeper-backups/")

	registry := channel.NewRegistry(app, nil)
	registerBackupAgentWithDataStream(t, registry, server.Id, newProgressingDataStream(
		progressMessage("tarring", "Creating archive", 0, 0),
		progressMessage("uploading", "Uploading archive", 512, 1024),
		completeMessage(),
	))

	service := NewBackupService(app, store.NewBackupStore(app), store.NewAuditStore(app), registry, nil)
	recordID, err := service.TriggerBackup(context.Background(), policy.Id, "user-a", "127.0.0.1")
	require.NoError(t, err)

	require.Eventually(t, func() bool {
		record, findErr := app.FindRecordById("backup_records", recordID)
		return findErr == nil && record.GetString("status") == "success"
	}, 5*time.Second, 20*time.Millisecond)

	record, err := app.FindRecordById("backup_records", recordID)
	require.NoError(t, err)

	var progress map[string]any
	require.NoError(t, record.UnmarshalJSONField("progress", &progress))
	require.Equal(t, "uploading", progress["status"])
	require.Equal(t, "Uploading archive", progress["message"])
	require.EqualValues(t, 512, progress["current"])
	require.EqualValues(t, 1024, progress["total"])
	require.NotEmpty(t, progress["updated_at"])
}

func TestTriggerRestorePersistsProgress(t *testing.T) {
	app := newBackupTestApp(t)
	saveS3Settings(t, app, newBackupS3Stub(t))

	server := createOnlineServer(t, app, "server-a")
	createVolume(t, app, server.Id, "postgres_data", "/var/lib/docker/volumes/postgres_data/_data")
	policy := createVolumePolicy(t, app, server.Id, "postgres_data", "dockeeper-backups/")
	recordID := saveTestRecord(t, app, "backup_records", map[string]any{
		"policy":       policy.Id,
		"volume_name":  "postgres_data",
		"server":       server.Id,
		"target_type":  "volume",
		"target_label": "postgres_data",
		"status":       "success",
		"s3_key":       "dockeeper-backups/server-a/postgres_data/20250101-000000-record.tar.gz",
		"started_at":   "2025-01-02 03:04:05.000Z",
		"completed_at": "2025-01-02 03:05:00.000Z",
	}).Id

	registry := channel.NewRegistry(app, nil)
	registerBackupAgentWithDataStream(t, registry, server.Id, newProgressingDataStream(
		progressMessage("downloading", "Downloading archive", 0, 1024),
		progressMessage("extracting", "Extracting archive", 256, 1024),
		completeMessage(),
	))

	service := NewBackupService(app, store.NewBackupStore(app), store.NewAuditStore(app), registry, nil)
	require.NoError(t, service.TriggerRestore(context.Background(), recordID, "user-a", "127.0.0.1"))

	require.Eventually(t, func() bool {
		record, findErr := app.FindRecordById("backup_records", recordID)
		if findErr != nil {
			return false
		}
		var progress map[string]any
		if unmarshalErr := record.UnmarshalJSONField("progress", &progress); unmarshalErr != nil {
			return false
		}
		return progress["status"] == "done"
	}, 5*time.Second, 20*time.Millisecond)

	record, err := app.FindRecordById("backup_records", recordID)
	require.NoError(t, err)
	require.Equal(t, "success", record.GetString("status"))
	var progress map[string]any
	require.NoError(t, record.UnmarshalJSONField("progress", &progress))
	require.Equal(t, "done", progress["status"])
}

func TestTriggerRestoreFailureKeepsBackupRecord(t *testing.T) {
	app := newBackupTestApp(t)
	saveS3Settings(t, app, newBackupS3Stub(t))

	server := createOnlineServer(t, app, "server-a")
	createVolume(t, app, server.Id, "postgres_data", "/var/lib/docker/volumes/postgres_data/_data")
	policy := createVolumePolicy(t, app, server.Id, "postgres_data", "dockeeper-backups/")
	recordID := saveTestRecord(t, app, "backup_records", map[string]any{
		"policy":       policy.Id,
		"volume_name":  "postgres_data",
		"server":       server.Id,
		"target_type":  "volume",
		"target_label": "postgres_data",
		"status":       "success",
		"s3_key":       "dockeeper-backups/server-a/postgres_data/20250101-000000-record.tar.gz",
		"started_at":   "2025-01-02 03:04:05.000Z",
		"completed_at": "2025-01-02 03:05:00.000Z",
	}).Id

	bus := events.NewBus()
	t.Cleanup(bus.Close)
	eventCh := make(chan events.Event, 4)
	bus.Subscribe(events.HandlerFunc(func(event events.Event) {
		eventCh <- event
	}))

	registry := channel.NewRegistry(app, nil)
	registerBackupAgentWithDataStream(t, registry, server.Id, newProgressingDataStream(
		progressMessage("downloading", "Downloading archive", 0, 1024),
		errorMessage("s3 unavailable"),
	))

	service := NewBackupService(app, store.NewBackupStore(app), store.NewAuditStore(app), registry, bus)
	require.NoError(t, service.TriggerRestore(context.Background(), recordID, "user-a", "127.0.0.1"))

	require.Eventually(t, func() bool {
		record, findErr := app.FindRecordById("backup_records", recordID)
		if findErr != nil {
			return false
		}
		var progress map[string]any
		if unmarshalErr := record.UnmarshalJSONField("progress", &progress); unmarshalErr != nil {
			return false
		}
		return progress["status"] == "failed"
	}, 5*time.Second, 20*time.Millisecond)

	record, err := app.FindRecordById("backup_records", recordID)
	require.NoError(t, err)
	require.Equal(t, "success", record.GetString("status"))
	require.Equal(t, "dockeeper-backups/server-a/postgres_data/20250101-000000-record.tar.gz", record.GetString("s3_key"))

	var failed events.Event
	require.Eventually(t, func() bool {
		select {
		case event := <-eventCh:
			if event.Type == events.BackupFailed {
				failed = event
				return true
			}
			return false
		default:
			return false
		}
	}, time.Second, 10*time.Millisecond)
	require.Contains(t, failed.Details["error"], "s3 unavailable")
}

func errorMessage(message string) *agentpb.OpenDataStreamRequest {
	return &agentpb.OpenDataStreamRequest{
		Payload: &agentpb.OpenDataStreamRequest_Error{
			Error: &agentpb.DataStreamError{Message: message},
		},
	}
}

func newBackupTestApp(t *testing.T) core.App {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	collections := []*core.Collection{
		core.NewBaseCollection("servers"),
		core.NewBaseCollection("volumes"),
		core.NewBaseCollection("backup_policies"),
		core.NewBaseCollection("backup_records"),
		core.NewBaseCollection("settings"),
		core.NewBaseCollection("audit_logs"),
		core.NewBaseCollection("host_apps"),
	}
	collections[0].Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
	)
	collections[1].Fields.Add(
		&core.TextField{Name: "server"},
		&core.TextField{Name: "name"},
		&core.TextField{Name: "mountpoint"},
	)
	collections[2].Fields.Add(
		&core.TextField{Name: "server"},
		&core.TextField{Name: "volume"},
		&core.TextField{Name: "target_type"},
		&core.TextField{Name: "app_source"},
		&core.TextField{Name: "app_name"},
		&core.JSONField{Name: "paths"},
		&core.JSONField{Name: "exclude"},
		&core.NumberField{Name: "max_bytes", OnlyInt: true},
		&core.TextField{Name: "s3_bucket"},
		&core.TextField{Name: "s3_prefix"},
		&core.TextField{Name: "schedule"},
		&core.NumberField{Name: "retention_days", OnlyInt: true},
		&core.BoolField{Name: "enabled"},
	)
	collections[3].Fields.Add(
		&core.TextField{Name: "policy"},
		&core.TextField{Name: "volume_name"},
		&core.TextField{Name: "server"},
		&core.TextField{Name: "target_type"},
		&core.TextField{Name: "app_source"},
		&core.TextField{Name: "app_name"},
		&core.TextField{Name: "target_label"},
		&core.TextField{Name: "status"},
		&core.TextField{Name: "s3_key"},
		&core.NumberField{Name: "size", OnlyInt: true},
		&core.TextField{Name: "error"},
		&core.JSONField{Name: "manifest"},
		&core.JSONField{Name: "progress"},
		&core.DateField{Name: "started_at"},
		&core.DateField{Name: "completed_at"},
	)
	collections[4].Fields.Add(
		&core.TextField{Name: "key"},
		&core.JSONField{Name: "value"},
	)
	collections[5].Fields.Add(
		&core.TextField{Name: "action"},
		&core.TextField{Name: "user"},
		&core.TextField{Name: "target_type"},
		&core.TextField{Name: "target_id"},
		&core.TextField{Name: "ip_address"},
		&core.JSONField{Name: "details"},
		&core.DateField{Name: "timestamp"},
	)
	collections[6].Fields.Add(
		&core.TextField{Name: "server"},
		&core.TextField{Name: "source"},
		&core.TextField{Name: "name"},
	)

	for _, collection := range collections {
		require.NoError(t, app.Save(collection))
	}

	return app
}

func newBackupS3Stub(t *testing.T) string {
	t.Helper()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "not found", http.StatusNotFound)
	}))
	t.Cleanup(server.Close)

	return server.URL
}

func saveS3Settings(t *testing.T, app core.App, endpoint string) {
	t.Helper()

	for key, value := range map[string]string{
		"s3_endpoint":   endpoint,
		"s3_access_key": "access",
		"s3_secret_key": "secret",
		"s3_region":     "us-east-1",
	} {
		saveTestRecord(t, app, "settings", map[string]any{"key": key, "value": value})
	}
}

func createOnlineServer(t *testing.T, app core.App, name string) *core.Record {
	t.Helper()

	return saveTestRecord(t, app, "servers", map[string]any{
		"name":     name,
		"hostname": name,
		"status":   "online",
	})
}

func createVolume(t *testing.T, app core.App, serverID, name, mountpoint string) *core.Record {
	t.Helper()

	return saveTestRecord(t, app, "volumes", map[string]any{
		"server":     serverID,
		"name":       name,
		"mountpoint": mountpoint,
	})
}

func createVolumePolicy(t *testing.T, app core.App, serverID, volume, prefix string) *core.Record {
	t.Helper()

	return saveTestRecord(t, app, "backup_policies", map[string]any{
		"server":         serverID,
		"volume":         volume,
		"target_type":    "volume",
		"s3_bucket":      "test-bucket",
		"s3_prefix":      prefix,
		"schedule":       "0 2 * * *",
		"retention_days": 30,
		"enabled":        true,
	})
}

func saveTestRecord(t *testing.T, app core.App, collection string, values map[string]any) *core.Record {
	t.Helper()

	col, err := app.FindCollectionByNameOrId(collection)
	require.NoError(t, err)

	record := core.NewRecord(col)
	for field, value := range values {
		record.Set(field, value)
	}
	require.NoError(t, app.Save(record))

	return record
}

func waitBackupKey(t *testing.T, app core.App, recordID string) string {
	t.Helper()

	var key string
	require.Eventually(t, func() bool {
		record, err := app.FindRecordById("backup_records", recordID)
		if err != nil || record.GetString("status") != "success" {
			return false
		}
		key = record.GetString("s3_key")
		return key != ""
	}, 5*time.Second, 20*time.Millisecond)

	return key
}

func registerBackupAgent(t *testing.T, registry *channel.Registry, serverID string) *recordingCommandStream {
	t.Helper()

	return registerBackupAgentWithDataStream(t, registry, serverID, nil)
}

func registerBackupAgentWithDataStream(t *testing.T, registry *channel.Registry, serverID string, dataStream agentpb.AgentDataStreamService_OpenDataStreamServer) *recordingCommandStream {
	t.Helper()

	stream := &recordingCommandStream{
		ctx:        context.Background(),
		signals:    make(chan *agentpb.OpenDataStreamSignal, 4),
		dataStream: dataStream,
	}
	agent := channel.NewAgentChannel(serverID, stream)
	stream.channel = agent
	t.Cleanup(agent.Close)
	registry.Register(serverID, agent)

	return stream
}

type recordingCommandStream struct {
	ctx        context.Context
	channel    *channel.AgentChannel
	signals    chan *agentpb.OpenDataStreamSignal
	dataStream agentpb.AgentDataStreamService_OpenDataStreamServer
}

func (s *recordingCommandStream) Send(msg *agentpb.OpenChannelResponse) error {
	signal := msg.GetOpenDataStream()
	if signal == nil {
		return nil
	}

	s.signals <- signal
	stream := s.dataStream
	if stream == nil {
		stream = &completingDataStream{}
	}
	s.channel.DeliverDataStream(signal.StreamId, stream)

	return nil
}

func (s *recordingCommandStream) Recv() (*agentpb.OpenChannelRequest, error) {
	<-s.ctx.Done()
	return nil, s.ctx.Err()
}

func (s *recordingCommandStream) SetHeader(metadata.MD) error  { return nil }
func (s *recordingCommandStream) SendHeader(metadata.MD) error { return nil }
func (s *recordingCommandStream) SetTrailer(metadata.MD)       {}
func (s *recordingCommandStream) Context() context.Context     { return s.ctx }
func (s *recordingCommandStream) SendMsg(any) error            { return nil }
func (s *recordingCommandStream) RecvMsg(any) error            { return nil }

func waitForDataStreamSignal(t *testing.T, stream *recordingCommandStream) *agentpb.OpenDataStreamSignal {
	t.Helper()

	select {
	case signal := <-stream.signals:
		return signal
	case <-time.After(5 * time.Second):
		t.Fatal("no data stream signal")
		return nil
	}
}

type completingDataStream struct {
	mu   sync.Mutex
	sent bool
}

func (s *completingDataStream) Send(*agentpb.OpenDataStreamResponse) error { return nil }

func (s *completingDataStream) Recv() (*agentpb.OpenDataStreamRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.sent {
		return nil, io.EOF
	}
	s.sent = true

	return &agentpb.OpenDataStreamRequest{
		Payload: &agentpb.OpenDataStreamRequest_Complete{Complete: &agentpb.DataStreamComplete{}},
	}, nil
}

func (s *completingDataStream) SetHeader(metadata.MD) error  { return nil }
func (s *completingDataStream) SendHeader(metadata.MD) error { return nil }
func (s *completingDataStream) SetTrailer(metadata.MD)       {}
func (s *completingDataStream) Context() context.Context     { return context.Background() }
func (s *completingDataStream) SendMsg(any) error            { return nil }
func (s *completingDataStream) RecvMsg(any) error            { return nil }

func newProgressingDataStream(messages ...*agentpb.OpenDataStreamRequest) *progressingDataStream {
	return &progressingDataStream{messages: messages}
}

func progressMessage(status, message string, current, total int64) *agentpb.OpenDataStreamRequest {
	return &agentpb.OpenDataStreamRequest{
		Payload: &agentpb.OpenDataStreamRequest_Progress{
			Progress: &agentpb.DataStreamProgress{
				Status:  status,
				Message: message,
				Current: current,
				Total:   total,
			},
		},
	}
}

func completeMessage() *agentpb.OpenDataStreamRequest {
	return &agentpb.OpenDataStreamRequest{
		Payload: &agentpb.OpenDataStreamRequest_Complete{Complete: &agentpb.DataStreamComplete{}},
	}
}

type progressingDataStream struct {
	mu       sync.Mutex
	messages []*agentpb.OpenDataStreamRequest
	index    int
}

func (s *progressingDataStream) Send(*agentpb.OpenDataStreamResponse) error { return nil }

func (s *progressingDataStream) Recv() (*agentpb.OpenDataStreamRequest, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.index >= len(s.messages) {
		return nil, io.EOF
	}
	message := s.messages[s.index]
	s.index++

	return message, nil
}

func (s *progressingDataStream) SetHeader(metadata.MD) error  { return nil }
func (s *progressingDataStream) SendHeader(metadata.MD) error { return nil }
func (s *progressingDataStream) SetTrailer(metadata.MD)       {}
func (s *progressingDataStream) Context() context.Context     { return context.Background() }
func (s *progressingDataStream) SendMsg(any) error            { return nil }
func (s *progressingDataStream) RecvMsg(any) error            { return nil }
