package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		servers, err := app.FindCollectionByNameOrId("servers")
		if err != nil {
			return err
		}
		servers.Fields.Add(&core.SelectField{
			Name:      "agent_runtime",
			Values:    []string{"host", "docker"},
			MaxSelect: 1,
		})
		return app.Save(servers)
	}, func(app core.App) error {
		servers, err := app.FindCollectionByNameOrId("servers")
		if err != nil {
			return err
		}
		servers.Fields.RemoveByName("agent_runtime")
		return app.Save(servers)
	})
}
