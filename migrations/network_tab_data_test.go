package migrations

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func TestNetworkTabDataMigration(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	healthChecks, err := app.FindCollectionByNameOrId(constants.CollHealthChecks)
	require.NoError(t, err)
	for _, name := range []string{"last_success_ms", "last_status_code"} {
		field, ok := healthChecks.Fields.GetByName(name).(*core.NumberField)
		require.True(t, ok, name)
		require.True(t, field.OnlyInt, name)
	}

	raw, err := app.FindCollectionByNameOrId(constants.CollServerConnectivityRaw)
	require.NoError(t, err)
	require.NotNil(t, raw.ListRule)
	require.NotNil(t, raw.ViewRule)
	require.Equal(t, dkUsersReadRule, *raw.ListRule)
	require.Equal(t, dkUsersReadRule, *raw.ViewRule)
	require.Nil(t, raw.CreateRule)
	require.Nil(t, raw.UpdateRule)
	require.Nil(t, raw.DeleteRule)
}

func TestNetworkTabDataRollback(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	require.NoError(t, rollbackNetworkTabData(app))

	healthChecks, err := app.FindCollectionByNameOrId(constants.CollHealthChecks)
	require.NoError(t, err)
	require.Nil(t, healthChecks.Fields.GetByName("last_success_ms"))
	require.Nil(t, healthChecks.Fields.GetByName("last_status_code"))

	raw, err := app.FindCollectionByNameOrId(constants.CollServerConnectivityRaw)
	require.NoError(t, err)
	require.Nil(t, raw.ListRule)
	require.Nil(t, raw.ViewRule)

	require.NoError(t, migrateNetworkTabData(app))
	require.NoError(t, migrateNetworkTabData(app))

	healthChecks, err = app.FindCollectionByNameOrId(constants.CollHealthChecks)
	require.NoError(t, err)
	require.NotNil(t, healthChecks.Fields.GetByName("last_success_ms"))
	require.NotNil(t, healthChecks.Fields.GetByName("last_status_code"))
}

func TestNetworkTabDataConnectivityAccessForDkUsers(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	users, err := app.FindCollectionByNameOrId(constants.CollDkUsers)
	require.NoError(t, err)
	user := core.NewRecord(users)
	user.SetEmail("network-tab@example.com")
	user.SetPassword("password123")
	user.Set("enabled", true)
	require.NoError(t, app.Save(user))
	token, err := user.NewStaticAuthToken(time.Hour)
	require.NoError(t, err)

	raw, err := app.FindCollectionByNameOrId(constants.CollServerConnectivityRaw)
	require.NoError(t, err)
	sample := core.NewRecord(raw)
	sample.Set("server", "srv000000000000")
	require.NoError(t, app.SaveNoValidate(sample))

	router, err := apis.NewRouter(app)
	require.NoError(t, err)
	mux, err := router.BuildMux()
	require.NoError(t, err)

	request := func(method, path, auth, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if auth != "" {
			req.Header.Set("Authorization", auth)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	listed := func(rec *httptest.ResponseRecorder) int {
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
		var body struct {
			TotalItems int `json:"totalItems"`
		}
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		return body.TotalItems
	}
	records := "/api/collections/server_connectivity_raw/records"

	require.Equal(t, 1, listed(request(http.MethodGet, records, token, "")))
	require.Equal(t, http.StatusOK, request(http.MethodGet, records+"/"+sample.Id, token, "").Code)
	require.Equal(t, 0, listed(request(http.MethodGet, records, "", "")))
	require.Equal(t, http.StatusNotFound, request(http.MethodGet, records+"/"+sample.Id, "", "").Code)
	require.Equal(t, http.StatusForbidden, request(http.MethodPost, records, token, `{"server":"x"}`).Code)
	require.Equal(t, http.StatusForbidden, request(http.MethodPatch, records+"/"+sample.Id, token, `{"server":"x"}`).Code)
	require.Equal(t, http.StatusForbidden, request(http.MethodDelete, records+"/"+sample.Id, token, "").Code)
	require.Equal(t, http.StatusForbidden, request(http.MethodGet, "/api/collections/containers/records", token, "").Code)
	require.Equal(t, http.StatusForbidden, request(http.MethodGet, "/api/collections/host_apps/records", token, "").Code)
}
