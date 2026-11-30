package migrations

import (
	"slices"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func init() {
	m.Register(migratePresetCapabilities, rollbackPresetCapabilities)
}

var presetCapabilities = map[string][]string{
	"Administrators": {
		constants.CapEventsView,
		constants.CapHealthView, constants.CapHealthManage,
		constants.CapBatchView, constants.CapBatchManage,
		constants.CapTagsView, constants.CapTagsManage,
		constants.CapNetworksView, constants.CapVolumesView,
	},
	"Operators": {
		constants.CapEventsView,
		constants.CapHealthView, constants.CapHealthManage,
		constants.CapBatchView, constants.CapBatchManage,
		constants.CapTagsView, constants.CapTagsManage,
		constants.CapSettingsView,
		constants.CapNetworksView, constants.CapVolumesView,
	},
	"Viewers": {
		constants.CapEventsView,
		constants.CapHealthView,
		constants.CapBatchView,
		constants.CapTagsView,
		constants.CapNetworksView, constants.CapVolumesView,
	},
}

const dkUsersReadRule = `@request.auth.collectionName = "dk_users"`

func migratePresetCapabilities(app core.App) error {
	if err := grantPresetCapabilities(app, presetCapabilities); err != nil {
		return err
	}
	return setCollectionReadRules(app, true)
}

func rollbackPresetCapabilities(app core.App) error {
	if err := revokePresetCapabilities(app, presetCapabilities); err != nil {
		return err
	}
	return setCollectionReadRules(app, false)
}

func grantPresetCapabilities(app core.App, grants map[string][]string) error {
	groups, err := app.FindRecordsByFilter(constants.CollGroups, "is_preset = true", "", 0, 0)
	if err != nil {
		return err
	}

	for _, group := range groups {
		extra, ok := grants[group.GetString("name")]
		if !ok {
			continue
		}
		capabilities := group.GetStringSlice("capabilities")
		changed := false
		for _, capability := range extra {
			if !slices.Contains(capabilities, capability) {
				capabilities = append(capabilities, capability)
				changed = true
			}
		}
		if !changed {
			continue
		}
		group.Set("capabilities", capabilities)
		if err := app.Save(group); err != nil {
			return err
		}
	}
	return nil
}

func revokePresetCapabilities(app core.App, grants map[string][]string) error {
	groups, err := app.FindRecordsByFilter(constants.CollGroups, "is_preset = true", "", 0, 0)
	if err != nil {
		return err
	}

	for _, group := range groups {
		revoked, ok := grants[group.GetString("name")]
		if !ok {
			continue
		}
		capabilities := group.GetStringSlice("capabilities")
		kept := make([]string, 0, len(capabilities))
		changed := false
		for _, capability := range capabilities {
			if slices.Contains(revoked, capability) {
				changed = true
				continue
			}
			kept = append(kept, capability)
		}
		if !changed {
			continue
		}
		group.Set("capabilities", kept)
		if err := app.Save(group); err != nil {
			return err
		}
	}
	return nil
}

func setCollectionReadRules(app core.App, enabled bool) error {
	for _, name := range []string{constants.CollNetworks, constants.CollVolumes} {
		col, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			return err
		}
		if enabled {
			if col.ListRule != nil && *col.ListRule == dkUsersReadRule &&
				col.ViewRule != nil && *col.ViewRule == dkUsersReadRule {
				continue
			}
			rule := dkUsersReadRule
			col.ListRule = &rule
			col.ViewRule = &rule
		} else {
			if col.ListRule == nil && col.ViewRule == nil {
				continue
			}
			col.ListRule = nil
			col.ViewRule = nil
		}
		if err := app.Save(col); err != nil {
			return err
		}
	}
	return nil
}
