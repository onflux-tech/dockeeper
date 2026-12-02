package store

import (
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func newHealthStoreFixture(t *testing.T) (*HealthStore, *tests.TestApp, string) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	checks := core.NewBaseCollection(constants.CollHealthChecks)
	checks.Fields.Add(
		&core.TextField{Name: "status"},
		&core.NumberField{Name: "consecutive_failures"},
		&core.NumberField{Name: "consecutive_successes"},
		&core.DateField{Name: "last_check_at"},
		&core.DateField{Name: "next_check_at"},
		&core.NumberField{Name: "last_success_ms", OnlyInt: true},
		&core.NumberField{Name: "last_status_code", OnlyInt: true},
	)
	require.NoError(t, app.Save(checks))

	record := core.NewRecord(checks)
	record.Set("status", "unknown")
	record.Set("last_success_ms", 40)
	record.Set("last_status_code", 204)
	require.NoError(t, app.Save(record))

	return NewHealthStore(app), app, record.Id
}

func updateCheck(t *testing.T, healthStore *HealthStore, id string, response *CheckResponse) {
	t.Helper()

	now := time.Now().UTC()
	require.NoError(t, healthStore.UpdateCheckStatus(id, "healthy", 0, 0, now, now.Add(30*time.Second), response))
}

func TestUpdateCheckStatusStoresResponse(t *testing.T) {
	healthStore, app, id := newHealthStoreFixture(t)
	ms := int64(87)

	updateCheck(t, healthStore, id, &CheckResponse{StatusCode: 200, SuccessMs: &ms})

	record, err := app.FindRecordById(constants.CollHealthChecks, id)
	require.NoError(t, err)
	require.Equal(t, "healthy", record.GetString("status"))
	require.Equal(t, 87, record.GetInt("last_success_ms"))
	require.Equal(t, 200, record.GetInt("last_status_code"))
}

func TestUpdateCheckStatusNilResponsePreservesLastResponse(t *testing.T) {
	healthStore, app, id := newHealthStoreFixture(t)

	updateCheck(t, healthStore, id, nil)

	record, err := app.FindRecordById(constants.CollHealthChecks, id)
	require.NoError(t, err)
	require.Equal(t, 40, record.GetInt("last_success_ms"))
	require.Equal(t, 204, record.GetInt("last_status_code"))
}

func TestUpdateCheckStatusZeroStatusCodeKeepsPreviousCode(t *testing.T) {
	healthStore, app, id := newHealthStoreFixture(t)
	ms := int64(12)

	updateCheck(t, healthStore, id, &CheckResponse{StatusCode: 0, SuccessMs: &ms})

	record, err := app.FindRecordById(constants.CollHealthChecks, id)
	require.NoError(t, err)
	require.Equal(t, 12, record.GetInt("last_success_ms"))
	require.Equal(t, 204, record.GetInt("last_status_code"))
}

func TestUpdateCheckStatusWithoutSuccessMsKeepsPreviousMs(t *testing.T) {
	healthStore, app, id := newHealthStoreFixture(t)

	updateCheck(t, healthStore, id, &CheckResponse{StatusCode: 503})

	record, err := app.FindRecordById(constants.CollHealthChecks, id)
	require.NoError(t, err)
	require.Equal(t, 40, record.GetInt("last_success_ms"))
	require.Equal(t, 503, record.GetInt("last_status_code"))
}

func TestUpdateCheckStatusStoresZeroSuccessMs(t *testing.T) {
	healthStore, app, id := newHealthStoreFixture(t)
	ms := int64(0)

	updateCheck(t, healthStore, id, &CheckResponse{StatusCode: 200, SuccessMs: &ms})

	record, err := app.FindRecordById(constants.CollHealthChecks, id)
	require.NoError(t, err)
	require.Equal(t, 0, record.GetInt("last_success_ms"))
}
