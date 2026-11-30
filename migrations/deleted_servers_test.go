package migrations

import (
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func TestDeletedServersMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	col, err := app.FindCollectionByNameOrId(constants.CollDeletedServers)
	require.NoError(t, err)

	require.NotNil(t, col.Fields.GetByName("server_id"))
	require.NotNil(t, col.Fields.GetByName("hostname"))
	require.NotNil(t, col.Fields.GetByName("deleted_at"))
	require.Contains(t, strings.Join(col.Indexes, "\n"), "idx_deleted_servers_hostname")
}
