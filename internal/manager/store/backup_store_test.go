package store

import (
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestCreateBackupRecordSetsVolumeTarget(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	records := core.NewBaseCollection("backup_records")
	records.Fields.Add(
		&core.TextField{Name: "policy"},
		&core.TextField{Name: "volume_name"},
		&core.TextField{Name: "server"},
		&core.SelectField{Name: "target_type", Values: []string{"volume", "host_app"}, MaxSelect: 1},
		&core.TextField{Name: "target_label"},
		&core.TextField{Name: "status"},
		&core.DateField{Name: "started_at"},
	)
	require.NoError(t, app.Save(records))

	s := NewBackupStore(app)
	id, err := s.CreateBackupRecord("pol1", "data", "srv1")
	require.NoError(t, err)

	reloaded, err := app.FindRecordById("backup_records", id)
	require.NoError(t, err)
	require.Equal(t, "volume", reloaded.GetString("target_type"))
	require.Equal(t, "data", reloaded.GetString("target_label"))
	require.Equal(t, "running", reloaded.GetString("status"))
}

func TestMarkBackupSuccessStoresChecksum(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	records := core.NewBaseCollection("backup_records")
	records.Fields.Add(
		&core.TextField{Name: "status"},
		&core.TextField{Name: "s3_key"},
		&core.NumberField{Name: "size", OnlyInt: true},
		&core.DateField{Name: "completed_at"},
		&core.JSONField{Name: "manifest"},
	)
	require.NoError(t, app.Save(records))

	record := core.NewRecord(records)
	record.Set("status", "running")
	require.NoError(t, app.Save(record))

	s := NewBackupStore(app)
	require.NoError(t, s.MarkBackupSuccess(record.Id, "backups/app.tar.gz", 42, "checksum-abc"))

	reloaded, err := app.FindRecordById("backup_records", record.Id)
	require.NoError(t, err)
	require.Equal(t, "success", reloaded.GetString("status"))
	require.Equal(t, "backups/app.tar.gz", reloaded.GetString("s3_key"))
	require.EqualValues(t, 42, reloaded.GetInt("size"))

	var manifest map[string]any
	require.NoError(t, reloaded.UnmarshalJSONField("manifest", &manifest))
	require.Equal(t, "checksum-abc", manifest["checksum"])
	require.EqualValues(t, 42, manifest["size"])
}

func TestUpdateBackupProgressStoresLastStatus(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	records := core.NewBaseCollection("backup_records")
	records.Fields.Add(
		&core.TextField{Name: "status"},
		&core.JSONField{Name: "progress"},
	)
	require.NoError(t, app.Save(records))

	record := core.NewRecord(records)
	record.Set("status", "running")
	require.NoError(t, app.Save(record))

	before, err := app.FindRecordById("backup_records", record.Id)
	require.NoError(t, err)
	require.Contains(t, []string{"", "null"}, before.GetString("progress"))

	s := NewBackupStore(app)
	require.NoError(t, s.UpdateBackupProgress(record.Id, "tarring", "Creating archive", 0, 0))
	require.NoError(t, s.UpdateBackupProgress(record.Id, "uploading", "Uploading archive", 512, 1024))

	reloaded, err := app.FindRecordById("backup_records", record.Id)
	require.NoError(t, err)

	var progress map[string]any
	require.NoError(t, reloaded.UnmarshalJSONField("progress", &progress))
	require.Equal(t, "uploading", progress["status"])
	require.Equal(t, "Uploading archive", progress["message"])
	require.EqualValues(t, 512, progress["current"])
	require.EqualValues(t, 1024, progress["total"])
	require.NotEmpty(t, progress["updated_at"])
}

func TestCleanupExpiredBackupsReturnsOnlyPolicyKeys(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	records := core.NewBaseCollection("backup_records")
	records.Fields.Add(
		&core.TextField{Name: "policy"},
		&core.TextField{Name: "status"},
		&core.TextField{Name: "s3_key"},
		&core.DateField{Name: "completed_at"},
	)
	require.NoError(t, app.Save(records))

	expired := time.Now().UTC().Add(-48 * time.Hour).Format(time.RFC3339)
	createRecord := func(policy, key string) *core.Record {
		record := core.NewRecord(records)
		record.Set("policy", policy)
		record.Set("status", "success")
		record.Set("s3_key", key)
		record.Set("completed_at", expired)
		require.NoError(t, app.Save(record))
		return record
	}

	first := createRecord("policy-a", "dockeeper-backups/server-a/postgres_data/20250101-000000-record-a.tar.gz")
	second := createRecord("policy-a", "dockeeper-backups/server-a/postgres_data/20250102-000000-record-b.tar.gz")
	other := createRecord("policy-b", "dockeeper-backups/server-b/postgres_data/20250101-000000-record-c.tar.gz")

	keys, err := NewBackupStore(app).CleanupExpiredBackups("policy-a", 1)
	require.NoError(t, err)
	require.ElementsMatch(t, []string{first.GetString("s3_key"), second.GetString("s3_key")}, keys)

	_, err = app.FindRecordById("backup_records", first.Id)
	require.Error(t, err)
	_, err = app.FindRecordById("backup_records", second.Id)
	require.Error(t, err)

	kept, err := app.FindRecordById("backup_records", other.Id)
	require.NoError(t, err)
	require.Equal(t, other.GetString("s3_key"), kept.GetString("s3_key"))
}
