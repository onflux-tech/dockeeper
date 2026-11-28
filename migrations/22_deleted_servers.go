package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func init() {
	m.Register(func(app core.App) error {
		col := core.NewBaseCollection(constants.CollDeletedServers)
		col.Fields.Add(
			&core.TextField{Name: "server_id", Required: true, Max: 255},
			&core.TextField{Name: "hostname", Required: true, Max: 255},
			&core.DateField{Name: "deleted_at", Required: true},
		)
		col.AddIndex("idx_deleted_servers_hostname", false, "hostname", "")
		return app.Save(col)
	}, func(app core.App) error {
		col, err := app.FindCollectionByNameOrId(constants.CollDeletedServers)
		if err != nil {
			return nil
		}
		return app.Delete(col)
	})
}
