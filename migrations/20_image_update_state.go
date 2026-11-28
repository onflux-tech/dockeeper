package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		containers, err := app.FindCollectionByNameOrId("containers")
		if err != nil {
			return err
		}
		containers.Fields.Add(
			&core.TextField{Name: "running_digest", Max: 255},
			&core.BoolField{Name: "update_available"},
		)
		return app.Save(containers)
	}, nil)
}
