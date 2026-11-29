package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		history, err := app.FindCollectionByNameOrId("update_history")
		if err != nil {
			return err
		}
		history.Fields.Add(
			&core.TextField{Name: "old_digest", Max: 255},
			&core.TextField{Name: "new_digest", Max: 255},
			&core.SelectField{
				Name:      "origin",
				Values:    []string{"manual", "auto"},
				MaxSelect: 1,
			},
		)
		return app.Save(history)
	}, nil)
}
