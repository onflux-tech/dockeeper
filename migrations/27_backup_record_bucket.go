package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func init() {
	m.Register(migrateBackupRecordBucket, rollbackBackupRecordBucket)
}

func migrateBackupRecordBucket(app core.App) error {
	records, err := app.FindCollectionByNameOrId(constants.CollBackupRecords)
	if err != nil {
		return fmt.Errorf("find collection %s: %w", constants.CollBackupRecords, err)
	}
	policy, ok := records.Fields.GetByName("policy").(*core.RelationField)
	if !ok {
		return fmt.Errorf("collection %s: relation field policy not found", constants.CollBackupRecords)
	}
	policy.Required = false
	records.Fields.Add(&core.TextField{Name: "s3_bucket", Max: 255})
	if err := app.Save(records); err != nil {
		return fmt.Errorf("save collection %s: %w", constants.CollBackupRecords, err)
	}
	return backfillBackupRecordBuckets(app)
}

func rollbackBackupRecordBucket(app core.App) error {
	records, err := app.FindCollectionByNameOrId(constants.CollBackupRecords)
	if err != nil {
		return fmt.Errorf("find collection %s: %w", constants.CollBackupRecords, err)
	}
	records.Fields.RemoveByName("s3_bucket")
	if err := app.Save(records); err != nil {
		return fmt.Errorf("save collection %s: %w", constants.CollBackupRecords, err)
	}
	return nil
}

func backfillBackupRecordBuckets(app core.App) error {
	records, err := app.FindRecordsByFilter(constants.CollBackupRecords, "s3_bucket = '' && policy != ''", "", 0, 0)
	if err != nil {
		return fmt.Errorf("list %s without bucket: %w", constants.CollBackupRecords, err)
	}
	for _, record := range records {
		policy, err := app.FindRecordById(constants.CollBackupPolicies, record.GetString("policy"))
		if err != nil {
			continue
		}
		record.Set("s3_bucket", policy.GetString("s3_bucket"))
		if err := app.SaveNoValidate(record); err != nil {
			return fmt.Errorf("backfill record %s: %w", record.Id, err)
		}
	}
	return nil
}
