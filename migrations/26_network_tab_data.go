package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func init() {
	m.Register(migrateNetworkTabData, rollbackNetworkTabData)
}

func migrateNetworkTabData(app core.App) error {
	healthChecks, err := app.FindCollectionByNameOrId(constants.CollHealthChecks)
	if err != nil {
		return fmt.Errorf("find collection %s: %w", constants.CollHealthChecks, err)
	}
	healthChecks.Fields.Add(
		&core.NumberField{Name: "last_success_ms", OnlyInt: true},
		&core.NumberField{Name: "last_status_code", OnlyInt: true},
	)
	if err := app.Save(healthChecks); err != nil {
		return fmt.Errorf("save collection %s: %w", constants.CollHealthChecks, err)
	}
	return setConnectivityRawReadRule(app, true)
}

func rollbackNetworkTabData(app core.App) error {
	healthChecks, err := app.FindCollectionByNameOrId(constants.CollHealthChecks)
	if err != nil {
		return fmt.Errorf("find collection %s: %w", constants.CollHealthChecks, err)
	}
	healthChecks.Fields.RemoveByName("last_success_ms")
	healthChecks.Fields.RemoveByName("last_status_code")
	if err := app.Save(healthChecks); err != nil {
		return fmt.Errorf("save collection %s: %w", constants.CollHealthChecks, err)
	}
	return setConnectivityRawReadRule(app, false)
}

func setConnectivityRawReadRule(app core.App, enabled bool) error {
	col, err := app.FindCollectionByNameOrId(constants.CollServerConnectivityRaw)
	if err != nil {
		return fmt.Errorf("find collection %s: %w", constants.CollServerConnectivityRaw, err)
	}
	if enabled {
		rule := dkUsersReadRule
		col.ListRule = &rule
		col.ViewRule = &rule
	} else {
		col.ListRule = nil
		col.ViewRule = nil
	}
	if err := app.Save(col); err != nil {
		return fmt.Errorf("save collection %s: %w", constants.CollServerConnectivityRaw, err)
	}
	return nil
}
