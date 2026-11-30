package routes

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func hostAppSummaryMux(t *testing.T, app core.App) http.Handler {
	t.Helper()

	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))

	router, err := apis.NewRouter(app)
	require.NoError(t, err)

	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterHostAppRoutes(e, nil, rbac)
		return e.Next()
	})
	require.NoError(t, err)

	mux, err := router.BuildMux()
	require.NoError(t, err)
	return mux
}

func TestHostAppSummaryCountsByServer(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapHostAppsView})

	server := core.NewRecord(mustCollection(t, fixture.app, constants.CollServers))
	server.Set("name", "host-app-server")
	server.Set("hostname", "host-app-host")
	server.Set("status", "online")
	require.NoError(t, fixture.app.Save(server))

	app := core.NewRecord(mustCollection(t, fixture.app, constants.CollHostApps))
	app.Set("server", server.Id)
	app.Set("source", "systemd")
	app.Set("name", "worker")
	app.Set("status", "running")
	require.NoError(t, fixture.app.Save(app))

	rec := performAuthorizedRequest(hostAppSummaryMux(t, fixture.app), http.MethodGet, "/api/dk/host-apps/summary", fixture.token)
	require.Equal(t, http.StatusOK, rec.Code)

	var body struct {
		Total    int            `json:"total"`
		ByServer map[string]int `json:"by_server"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, 1, body.Total)
	require.Equal(t, 1, body.ByServer[server.Id])
}

func TestHostAppSummaryRequiresHostAppsView(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapServersView})

	rec := performAuthorizedRequest(hostAppSummaryMux(t, fixture.app), http.MethodGet, "/api/dk/host-apps/summary", fixture.token)
	require.Equal(t, http.StatusForbidden, rec.Code)
}
