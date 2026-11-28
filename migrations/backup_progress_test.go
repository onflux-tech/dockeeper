package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestBackupProgressMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	records, err := app.FindCollectionByNameOrId("backup_records")
	require.NoError(t, err)

	field, ok := records.Fields.GetByName("progress").(*core.JSONField)
	require.True(t, ok)
	require.False(t, field.Required)
}
