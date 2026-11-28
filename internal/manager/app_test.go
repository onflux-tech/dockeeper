package manager

import (
	"embed"
	"testing"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func TestBootstrapRegistersServerDeleteMarker(t *testing.T) {
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: t.TempDir()})
	require.NoError(t, app.Bootstrap())
	t.Cleanup(func() { require.NoError(t, app.ResetBootstrapState()) })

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

	Bootstrap(app, "test", "test", embed.FS{})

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
}
