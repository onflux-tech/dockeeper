package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestBackupRecordRequiresExistingRelations(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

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
	policy.Set("enabled", true)
	require.NoError(t, app.Save(policy))

	records, err := app.FindCollectionByNameOrId("backup_records")
	require.NoError(t, err)

	record := core.NewRecord(records)
	record.Set("policy", policy.Id)
	record.Set("server", "missing-server")
	record.Set("volume_name", "postgres_data")
	record.Set("target_type", "volume")
	record.Set("target_label", "postgres_data")
	record.Set("status", "running")
	require.ErrorContains(t, app.Save(record), "Failed to find all relation records")
}
