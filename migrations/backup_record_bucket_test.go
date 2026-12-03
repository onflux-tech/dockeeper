package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestBackupRecordBucketMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	records, err := app.FindCollectionByNameOrId("backup_records")
	require.NoError(t, err)
	policyField, ok := records.Fields.GetByName("policy").(*core.RelationField)
	require.True(t, ok)
	require.False(t, policyField.Required)
	require.True(t, policyField.CascadeDelete)
	_, ok = records.Fields.GetByName("s3_bucket").(*core.TextField)
	require.True(t, ok)

	servers, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	server := core.NewRecord(servers)
	server.Set("name", "server-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	policies, err := app.FindCollectionByNameOrId("backup_policies")
	require.NoError(t, err)
	policy := core.NewRecord(policies)
	policy.Set("server", server.Id)
	policy.Set("volume", "postgres_data")
	policy.Set("target_type", "volume")
	policy.Set("s3_bucket", "bucket-a")
	require.NoError(t, app.Save(policy))

	legacy := core.NewRecord(records)
	legacy.Set("policy", policy.Id)
	legacy.Set("server", server.Id)
	legacy.Set("volume_name", "postgres_data")
	legacy.Set("status", "success")
	require.NoError(t, app.Save(legacy))

	require.NoError(t, backfillBackupRecordBuckets(app))

	reloaded, err := app.FindRecordById("backup_records", legacy.Id)
	require.NoError(t, err)
	require.Equal(t, "bucket-a", reloaded.GetString("s3_bucket"))

	detached := core.NewRecord(records)
	detached.Set("server", server.Id)
	detached.Set("volume_name", "postgres_data")
	detached.Set("status", "success")
	require.NoError(t, app.Save(detached))
}
