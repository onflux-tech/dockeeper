package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestImageUpdateStateMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	col, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)

	digest, ok := col.Fields.GetByName("running_digest").(*core.TextField)
	require.True(t, ok)
	require.Equal(t, 255, digest.Max)

	_, ok = col.Fields.GetByName("update_available").(*core.BoolField)
	require.True(t, ok)
}
