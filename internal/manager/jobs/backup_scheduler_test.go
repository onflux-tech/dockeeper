package jobs

import (
	"testing"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
)

func TestScheduledBackupWithoutS3RecordsFailureAndEvent(t *testing.T) {
	harness := newSchedulerHarness(t)
	server := createSchedulerServer(t, harness.app, "server-a", "online")
	createSchedulerVolume(t, harness.app, server.Id, "postgres_data")
	policy := createSchedulerVolumePolicy(t, harness.app, server.Id, "postgres_data")

	harness.run()

	records := harness.records(policy.Id)
	require.Len(t, records, 1)
	require.Equal(t, "failed", records[0].GetString("status"))
	require.Equal(t, "postgres_data", records[0].GetString("target_label"))
	require.Contains(t, records[0].GetString("error"), "S3 settings not configured")
	require.NotEmpty(t, records[0].GetString("completed_at"))

	event := harness.waitBackupFailed(t)
	require.Equal(t, server.Id, event.ServerID)
	require.Equal(t, "postgres_data", event.ContainerName)
	require.Contains(t, event.Details["error"], "S3 settings not configured")
}

func TestScheduledBackupOfflineServerRecordsFailureAndEvent(t *testing.T) {
	harness := newSchedulerHarness(t)
	saveSchedulerS3Settings(t, harness.app)
	server := createSchedulerServer(t, harness.app, "server-a", "offline")
	createSchedulerVolume(t, harness.app, server.Id, "postgres_data")
	policy := createSchedulerVolumePolicy(t, harness.app, server.Id, "postgres_data")

	harness.run()

	records := harness.records(policy.Id)
	require.Len(t, records, 1)
	require.Equal(t, "failed", records[0].GetString("status"))
	require.Equal(t, "server is offline", records[0].GetString("error"))
	require.Equal(t, "postgres_data", records[0].GetString("target_label"))

	event := harness.waitBackupFailed(t)
	require.Equal(t, "server is offline", event.Details["error"])
}

func TestScheduledBackupMissingVolumeRecordsFailureAndEvent(t *testing.T) {
	harness := newSchedulerHarness(t)
	server := createSchedulerServer(t, harness.app, "server-a", "online")
	policy := createSchedulerVolumePolicy(t, harness.app, server.Id, "missing_data")

	harness.run()

	records := harness.records(policy.Id)
	require.Len(t, records, 1)
	require.Equal(t, "failed", records[0].GetString("status"))
	require.Equal(t, "missing_data", records[0].GetString("target_label"))
	require.Contains(t, records[0].GetString("error"), "volume missing_data not found on server")

	event := harness.waitBackupFailed(t)
	require.Contains(t, event.Details["error"], "volume missing_data not found")
}

func TestScheduledBackupKeepsSingleRecordWhenPolicyIsNotDue(t *testing.T) {
	harness := newSchedulerHarness(t)
	server := createSchedulerServer(t, harness.app, "server-a", "online")
	createSchedulerVolume(t, harness.app, server.Id, "postgres_data")
	policy := createSchedulerVolumePolicy(t, harness.app, server.Id, "postgres_data")

	harness.run()
	harness.run()

	require.Len(t, harness.records(policy.Id), 1)
}

func TestScheduledAppBackupInvalidTargetRecordsFailureAndEvent(t *testing.T) {
	harness := newSchedulerHarness(t)
	server := createSchedulerServer(t, harness.app, "server-a", "online")
	policy := createSchedulerAppPolicy(t, harness.app, server.Id, "systemd", "nginx.service")
	policy.Set("paths", []string{})
	require.NoError(t, harness.app.Save(policy))

	harness.run()

	records := harness.records(policy.Id)
	require.Len(t, records, 1)
	require.Equal(t, "failed", records[0].GetString("status"))
	require.Equal(t, "systemd/nginx.service", records[0].GetString("target_label"))
	require.Contains(t, records[0].GetString("error"), "invalid backup target")

	event := harness.waitBackupFailed(t)
	require.Contains(t, event.Details["error"], "invalid backup target")
}

func TestScheduledAppBackupMissingAppRecordsFailureAndEvent(t *testing.T) {
	harness := newSchedulerHarness(t)
	server := createSchedulerServer(t, harness.app, "server-a", "online")
	policy := createSchedulerAppPolicy(t, harness.app, server.Id, "systemd", "nginx.service")

	harness.run()

	records := harness.records(policy.Id)
	require.Len(t, records, 1)
	require.Equal(t, "failed", records[0].GetString("status"))
	require.Equal(t, "systemd/nginx.service", records[0].GetString("target_label"))
	require.Contains(t, records[0].GetString("error"), "host app systemd/nginx.service not found")

	event := harness.waitBackupFailed(t)
	require.Equal(t, "systemd/nginx.service", event.ContainerName)
}

type schedulerHarness struct {
	app     core.App
	service *services.BackupService
	store   *store.BackupStore
	eventCh chan events.Event
}

func newSchedulerHarness(t *testing.T) *schedulerHarness {
	t.Helper()

	app := newSchedulerTestApp(t)
	bus := events.NewBus()
	t.Cleanup(bus.Close)

	eventCh := make(chan events.Event, 8)
	bus.Subscribe(events.HandlerFunc(func(event events.Event) {
		eventCh <- event
	}))

	backupStore := store.NewBackupStore(app)
	service := services.NewBackupService(app, backupStore, store.NewAuditStore(app), channel.NewRegistry(app, nil), bus)

	return &schedulerHarness{app: app, service: service, store: backupStore, eventCh: eventCh}
}

func (h *schedulerHarness) run() {
	runScheduledBackups(h.app, h.service, h.store)
}

func (h *schedulerHarness) records(policyID string) []*core.Record {
	records, err := h.app.FindRecordsByFilter(
		"backup_records",
		"policy = {:policy}",
		"",
		0, 0,
		dbx.Params{"policy": policyID},
	)
	if err != nil {
		return nil
	}
	return records
}

func (h *schedulerHarness) waitBackupFailed(t *testing.T) events.Event {
	t.Helper()

	var failed events.Event
	require.Eventually(t, func() bool {
		select {
		case event := <-h.eventCh:
			if event.Type == events.BackupFailed {
				failed = event
				return true
			}
			return false
		default:
			return false
		}
	}, time.Second, 10*time.Millisecond)

	return failed
}

func newSchedulerTestApp(t *testing.T) core.App {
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
		&core.AutodateField{Name: "created", OnCreate: true},
	)
	collections[3].Fields.Add(
		&core.TextField{Name: "policy"},
		&core.TextField{Name: "volume_name"},
		&core.TextField{Name: "server"},
		&core.TextField{Name: "target_type"},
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

func createSchedulerServer(t *testing.T, app core.App, name, status string) *core.Record {
	t.Helper()

	return saveSchedulerRecord(t, app, "servers", map[string]any{
		"name":     name,
		"hostname": name,
		"status":   status,
	})
}

func createSchedulerVolume(t *testing.T, app core.App, serverID, name string) *core.Record {
	t.Helper()

	return saveSchedulerRecord(t, app, "volumes", map[string]any{
		"server":     serverID,
		"name":       name,
		"mountpoint": "/var/lib/docker/volumes/" + name + "/_data",
	})
}

func createSchedulerVolumePolicy(t *testing.T, app core.App, serverID, volume string) *core.Record {
	t.Helper()

	return saveSchedulerRecord(t, app, "backup_policies", map[string]any{
		"server":         serverID,
		"volume":         volume,
		"target_type":    "volume",
		"s3_bucket":      "test-bucket",
		"s3_prefix":      "dockeeper-backups",
		"schedule":       "0 2 * * *",
		"retention_days": 30,
		"enabled":        true,
	})
}

func createSchedulerAppPolicy(t *testing.T, app core.App, serverID, source, name string) *core.Record {
	t.Helper()

	return saveSchedulerRecord(t, app, "backup_policies", map[string]any{
		"server":         serverID,
		"target_type":    "host_app",
		"app_source":     source,
		"app_name":       name,
		"paths":          []string{"/etc/nginx"},
		"s3_bucket":      "test-bucket",
		"s3_prefix":      "dockeeper-backups",
		"schedule":       "0 2 * * *",
		"retention_days": 30,
		"enabled":        true,
	})
}

func saveSchedulerS3Settings(t *testing.T, app core.App) {
	t.Helper()

	for key, value := range map[string]string{
		"s3_endpoint":   "http://127.0.0.1:9000",
		"s3_access_key": "access",
		"s3_secret_key": "secret",
		"s3_region":     "us-east-1",
	} {
		saveSchedulerRecord(t, app, "settings", map[string]any{"key": key, "value": value})
	}
}

func saveSchedulerRecord(t *testing.T, app core.App, collection string, values map[string]any) *core.Record {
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
