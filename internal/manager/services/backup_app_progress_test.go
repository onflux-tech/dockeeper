package services

import (
	"context"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
)

func TestTriggerAppBackupPersistsProgress(t *testing.T) {
	app := newBackupTestApp(t)
	saveS3Settings(t, app, newBackupS3Stub(t))

	server := createOnlineServer(t, app, "server-a")
	saveTestRecord(t, app, "host_apps", map[string]any{
		"server": server.Id,
		"source": "systemd",
		"name":   "nginx.service",
	})
	policy := saveTestRecord(t, app, "backup_policies", map[string]any{
		"server":      server.Id,
		"target_type": "host_app",
		"app_source":  "systemd",
		"app_name":    "nginx.service",
		"paths":       []string{"/etc/nginx"},
		"s3_bucket":   "test-bucket",
		"s3_prefix":   "dockeeper-backups",
	})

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
	require.EqualValues(t, 512, progress["current"])
	require.EqualValues(t, 1024, progress["total"])
}

func TestTriggerAppRestorePersistsProgress(t *testing.T) {
	app := newBackupTestApp(t)
	saveS3Settings(t, app, newBackupS3Stub(t))

	server := createOnlineServer(t, app, "server-a")
	policy := saveTestRecord(t, app, "backup_policies", map[string]any{
		"server":      server.Id,
		"target_type": "host_app",
		"app_source":  "systemd",
		"app_name":    "nginx.service",
		"paths":       []string{"/etc/nginx"},
		"s3_bucket":   "test-bucket",
		"s3_prefix":   "dockeeper-backups",
	})
	recordID := saveTestRecord(t, app, "backup_records", map[string]any{
		"policy":       policy.Id,
		"server":       server.Id,
		"target_type":  "host_app",
		"app_source":   "systemd",
		"app_name":     "nginx.service",
		"target_label": "systemd/nginx.service",
		"status":       "success",
		"s3_key":       "dockeeper-backups/nginx.service/20250101-000000.tar.gz",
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
	require.Equal(t, "Restore complete", progress["message"])
}
