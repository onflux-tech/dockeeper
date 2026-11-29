package migrations

import (
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestUpdateHistoryDetailsMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	col, err := app.FindCollectionByNameOrId("update_history")
	require.NoError(t, err)

	oldDigest, ok := col.Fields.GetByName("old_digest").(*core.TextField)
	require.True(t, ok)
	require.Equal(t, 255, oldDigest.Max)
	require.False(t, oldDigest.Required)

	newDigest, ok := col.Fields.GetByName("new_digest").(*core.TextField)
	require.True(t, ok)
	require.Equal(t, 255, newDigest.Max)
	require.False(t, newDigest.Required)

	origin, ok := col.Fields.GetByName("origin").(*core.SelectField)
	require.True(t, ok)
	require.Equal(t, []string{"manual", "auto"}, origin.Values)
	require.Equal(t, 1, origin.MaxSelect)
	require.False(t, origin.Required)

	servers, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	containers, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)
	container := core.NewRecord(containers)
	container.Set("server", server.Id)
	container.Set("container_id", "abc")
	container.Set("name", "app")
	container.Set("image", "repo:1")
	container.Set("status", "running")
	require.NoError(t, app.Save(container))

	legacy := core.NewRecord(col)
	legacy.Set("container", container.Id)
	legacy.Set("server", server.Id)
	legacy.Set("old_image", "repo:1")
	legacy.Set("new_image", "repo:1")
	legacy.Set("status", "success")
	legacy.Set("started_at", time.Now().UTC())
	require.NoError(t, app.Save(legacy))

	reloaded, err := app.FindRecordById("update_history", legacy.Id)
	require.NoError(t, err)
	require.Empty(t, reloaded.GetString("old_digest"))
	require.Empty(t, reloaded.GetString("new_digest"))
	require.Empty(t, reloaded.GetString("origin"))
}
