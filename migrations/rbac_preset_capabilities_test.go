package migrations

import (
	"testing"

	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

var expectedPresetCapabilities = map[string][]string{
	"Administrators": {
		"servers.view", "servers.manage",
		"containers.view", "containers.manage",
		"images.view", "images.manage",
		"compose.view", "compose.manage",
		"networks.view", "networks.manage",
		"volumes.view", "volumes.manage",
		"backups.view", "backups.manage",
		"alerts.view", "alerts.manage",
		"notifications.view", "notifications.manage",
		"settings.view", "settings.manage",
		"users.view", "users.manage",
		"audit.view", "traefik.view",
		"proxies.view",
		"host.apps.view", "host.apps.manage",
		"events.view",
		"health.view", "health.manage",
		"batch.view", "batch.manage",
		"tags.view", "tags.manage",
	},
	"Operators": {
		"servers.view",
		"containers.view", "containers.manage",
		"images.view", "images.manage",
		"compose.view", "compose.manage",
		"networks.view", "networks.manage",
		"volumes.view", "volumes.manage",
		"backups.view", "backups.manage",
		"alerts.view",
		"notifications.view",
		"settings.view",
		"audit.view", "traefik.view",
		"proxies.view",
		"host.apps.view", "host.apps.manage",
		"events.view",
		"health.view", "health.manage",
		"batch.view", "batch.manage",
		"tags.view", "tags.manage",
	},
	"Viewers": {
		"servers.view",
		"containers.view",
		"images.view",
		"compose.view",
		"networks.view",
		"volumes.view",
		"backups.view",
		"alerts.view",
		"notifications.view",
		"settings.view",
		"audit.view", "traefik.view",
		"proxies.view",
		"host.apps.view",
		"events.view",
		"health.view",
		"batch.view",
		"tags.view",
	},
}

func TestRBACPresetCapabilitiesMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	for name, expected := range expectedPresetCapabilities {
		group, err := app.FindFirstRecordByFilter("groups", "name = {:name}", map[string]any{"name": name})
		require.NoError(t, err)
		require.ElementsMatch(t, expected, group.GetStringSlice("capabilities"), name)
	}
}

func TestRBACPresetCapabilitiesCollectionRules(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	for _, name := range []string{"networks", "volumes"} {
		col, err := app.FindCollectionByNameOrId(name)
		require.NoError(t, err)
		require.NotNil(t, col.ListRule, name)
		require.Equal(t, `@request.auth.collectionName = "dk_users"`, *col.ListRule, name)
		require.NotNil(t, col.ViewRule, name)
		require.Equal(t, `@request.auth.collectionName = "dk_users"`, *col.ViewRule, name)
		require.Nil(t, col.CreateRule, name)
		require.Nil(t, col.UpdateRule, name)
		require.Nil(t, col.DeleteRule, name)
	}

	settings, err := app.FindCollectionByNameOrId("settings")
	require.NoError(t, err)
	require.Nil(t, settings.ListRule)
	require.Nil(t, settings.ViewRule)
}

func TestRBACPresetCapabilitiesMigrationIsIdempotent(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	require.NoError(t, migratePresetCapabilities(app))

	for name, expected := range expectedPresetCapabilities {
		group, err := app.FindFirstRecordByFilter("groups", "name = {:name}", map[string]any{"name": name})
		require.NoError(t, err)
		capabilities := group.GetStringSlice("capabilities")
		require.Equal(t, len(capabilities), len(uniqueStrings(capabilities)), name)
		require.ElementsMatch(t, expected, capabilities, name)
	}
}

func TestRBACPresetCapabilitiesRollback(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	require.NoError(t, rollbackPresetCapabilities(app))

	for name, removed := range presetCapabilities {
		group, err := app.FindFirstRecordByFilter("groups", "name = {:name}", map[string]any{"name": name})
		require.NoError(t, err)
		capabilities := group.GetStringSlice("capabilities")
		for _, capability := range removed {
			require.NotContains(t, capabilities, capability, name)
		}
	}

	for _, name := range []string{"networks", "volumes"} {
		col, err := app.FindCollectionByNameOrId(name)
		require.NoError(t, err)
		require.Nil(t, col.ListRule, name)
		require.Nil(t, col.ViewRule, name)
	}

	group, err := app.FindFirstRecordByFilter("groups", "name = {:name}", map[string]any{"name": "Viewers"})
	require.NoError(t, err)
	require.Contains(t, group.GetStringSlice("capabilities"), constants.CapSettingsView)
}

func TestRBACPresetCapabilitiesSkipsMissingPreset(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	viewers, err := app.FindFirstRecordByFilter("groups", "name = {:name}", map[string]any{"name": "Viewers"})
	require.NoError(t, err)
	require.NoError(t, app.Delete(viewers))

	require.NoError(t, migratePresetCapabilities(app))

	admins, err := app.FindFirstRecordByFilter("groups", "name = {:name}", map[string]any{"name": "Administrators"})
	require.NoError(t, err)
	require.Contains(t, admins.GetStringSlice("capabilities"), constants.CapEventsView)

	_, err = app.FindFirstRecordByFilter("groups", "name = {:name}", map[string]any{"name": "Viewers"})
	require.Error(t, err)
}

func TestCapabilitiesIncludeCollectionRead(t *testing.T) {
	require.Equal(t, "networks.view", constants.CapNetworksView)
	require.Equal(t, "volumes.view", constants.CapVolumesView)
	require.Contains(t, constants.AllCapabilities, constants.CapNetworksView)
	require.Contains(t, constants.AllCapabilities, constants.CapVolumesView)
}
