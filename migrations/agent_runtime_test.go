package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestServerAgentRuntimeMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	col, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)

	field, ok := col.Fields.GetByName("agent_runtime").(*core.SelectField)
	require.True(t, ok)
	require.Equal(t, []string{"host", "docker"}, field.Values)
	require.Equal(t, 1, field.MaxSelect)
	require.False(t, field.Required)

	server := core.NewRecord(col)
	server.Set("name", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	reloaded, err := app.FindRecordById("servers", server.Id)
	require.NoError(t, err)
	require.Empty(t, reloaded.GetString("agent_runtime"))
}
