package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func init() {
	m.Register(migrateDKUsersCollectionReads, rollbackDKUsersCollectionReads)
}

type capabilityRead struct {
	view        string
	manage      string
	collections []string
}

var dkUsersCollectionReads = []capabilityRead{
	{view: constants.CapContainersView, manage: constants.CapContainersManage, collections: []string{
		constants.CollContainers,
		constants.CollContainerMetricsRaw,
		constants.CollContainerMetricsHourly,
		constants.CollContainerMetricsDaily,
	}},
	{view: constants.CapServersView, manage: constants.CapServersManage, collections: []string{
		constants.CollServerMetricsRaw,
		constants.CollServerMetricsHourly,
		constants.CollServerMetricsDaily,
	}},
	{view: constants.CapHostAppsView, manage: constants.CapHostAppsManage, collections: []string{
		constants.CollHostApps,
		constants.CollHostProcesses,
		constants.CollHostAppMetricsRaw,
	}},
	{view: constants.CapBackupsView, manage: constants.CapBackupsManage, collections: []string{
		constants.CollBackupPolicies,
		constants.CollBackupRecords,
	}},
}

func capabilityReadRule(view, manage string) string {
	return fmt.Sprintf(
		`@request.auth.collectionName = "%s" && @request.auth.enabled = true && @collection.%s.user ?= @request.auth.id && (@collection.%s.group.capabilities ?~ '"%s"' || @collection.%s.group.capabilities ?~ '"%s"')`,
		constants.CollDkUsers, constants.CollGroupMembers, constants.CollGroupMembers, view, constants.CollGroupMembers, manage,
	)
}

func migrateDKUsersCollectionReads(app core.App) error {
	for _, read := range dkUsersCollectionReads {
		rule := capabilityReadRule(read.view, read.manage)
		for _, name := range read.collections {
			if err := setCollectionReadRule(app, name, &rule); err != nil {
				return err
			}
		}
	}
	return nil
}

func rollbackDKUsersCollectionReads(app core.App) error {
	for _, read := range dkUsersCollectionReads {
		for _, name := range read.collections {
			if err := setCollectionReadRule(app, name, nil); err != nil {
				return err
			}
		}
	}
	return nil
}

func setCollectionReadRule(app core.App, name string, rule *string) error {
	collection, err := app.FindCollectionByNameOrId(name)
	if err != nil {
		return fmt.Errorf("find collection %s: %w", name, err)
	}
	if sameRule(collection.ListRule, rule) && sameRule(collection.ViewRule, rule) {
		return nil
	}
	collection.ListRule = rule
	collection.ViewRule = rule
	if err := app.Save(collection); err != nil {
		return fmt.Errorf("save read rule of %s: %w", name, err)
	}
	return nil
}

func sameRule(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}
