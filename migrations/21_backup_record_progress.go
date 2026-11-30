package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func init() {
	m.Register(func(app core.App) error {
		records, err := app.FindCollectionByNameOrId(constants.CollBackupRecords)
		if err != nil {
			return err
		}
		records.Fields.Add(&core.JSONField{Name: "progress"})
		return app.Save(records)
	}, nil)
}
