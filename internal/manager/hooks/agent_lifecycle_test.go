package hooks

import (
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func newAgentLifecycleTestApp(t *testing.T) (*tests.TestApp, *core.Collection) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := core.NewBaseCollection("servers")
	servers.Fields.Add(
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
		&core.DateField{Name: "last_seen"},
	)
	require.NoError(t, app.Save(servers))

	return app, servers
}

func TestUpdateHeartbeatDistinguishesMissingRecord(t *testing.T) {
	app, servers := newAgentLifecycleTestApp(t)

	record := core.NewRecord(servers)
	record.Set("hostname", "host-a")
	record.Set("status", "offline")
	require.NoError(t, app.Save(record))

	found, err := UpdateHeartbeat(app, nil, record.Id)
	require.True(t, found)
	require.NoError(t, err)

	found, err = UpdateHeartbeat(app, nil, "missing")
	require.False(t, found)
	require.NoError(t, err)
}

func TestUpdateHeartbeatReportsDatabaseErrors(t *testing.T) {
	app, servers := newAgentLifecycleTestApp(t)

	record := core.NewRecord(servers)
	record.Set("hostname", "host-a")
	require.NoError(t, app.Save(record))
	db, ok := app.ConcurrentDB().(*dbx.DB)
	require.True(t, ok)
	require.NoError(t, db.Close())

	found, err := UpdateHeartbeat(app, nil, record.Id)
	require.False(t, found)
	require.Error(t, err)
}
