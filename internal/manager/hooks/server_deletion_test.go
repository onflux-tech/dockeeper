package hooks

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func newServerDeletionTestApp(t *testing.T) (*tests.TestApp, *core.Collection) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := core.NewBaseCollection(constants.CollServers)
	servers.Fields.Add(
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
		&core.DateField{Name: "last_seen"},
	)
	require.NoError(t, app.Save(servers))

	deleted := core.NewBaseCollection(constants.CollDeletedServers)
	deleted.Fields.Add(
		&core.TextField{Name: "server_id"},
		&core.TextField{Name: "hostname"},
		&core.DateField{Name: "deleted_at"},
	)
	require.NoError(t, app.Save(deleted))

	return app, servers
}

func TestDeletedServerMarkerValues(t *testing.T) {
	app, servers := newServerDeletionTestApp(t)
	RegisterServerDeleteMarker(app)

	server := core.NewRecord(servers)
	server.Set("hostname", "host-a")
	require.NoError(t, app.Save(server))
	require.NoError(t, app.Delete(server))

	markers, err := app.FindRecordsByFilter(
		constants.CollDeletedServers,
		"hostname = 'host-a'",
		"", 0, 0,
	)
	require.NoError(t, err)
	require.Len(t, markers, 1)
	require.Equal(t, server.Id, markers[0].GetString("server_id"))
	require.NotEmpty(t, markers[0].GetString("deleted_at"))
}

func TestDeletedHostnameSkipsMarkerWhenDuplicateLives(t *testing.T) {
	app, servers := newServerDeletionTestApp(t)
	RegisterServerDeleteMarker(app)

	removed := core.NewRecord(servers)
	removed.Set("hostname", "host-a")
	require.NoError(t, app.Save(removed))

	live := core.NewRecord(servers)
	live.Set("hostname", "host-a")
	require.NoError(t, app.Save(live))

	require.NoError(t, app.Delete(removed))

	markers, err := app.FindRecordsByFilter(
		constants.CollDeletedServers,
		"hostname = 'host-a'",
		"", 0, 0,
	)
	require.NoError(t, err)
	require.Empty(t, markers)
}
