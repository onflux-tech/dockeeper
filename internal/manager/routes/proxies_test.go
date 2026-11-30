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

func proxyRoutesMux(t *testing.T, app core.App) http.Handler {
	t.Helper()

	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))
	router, err := apis.NewRouter(app)
	require.NoError(t, err)

	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterProxyRoutes(e, app, rbac)
		return e.Next()
	})
	require.NoError(t, err)

	mux, err := router.BuildMux()
	require.NoError(t, err)
	return mux
}

func TestProxyRouteListSearchMatchesHosts(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapProxiesView})
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "api", []string{"api.example.com"}, "healthy")

	rec := performAuthorizedRequest(proxyRoutesMux(t, fixture.app), http.MethodGet, "/api/dk/proxies/routes?search=example", fixture.token)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

	var body struct {
		TotalItems int `json:"totalItems"`
		Items      []struct {
			Name string `json:"name"`
		} `json:"items"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, 1, body.TotalItems)
	require.Len(t, body.Items, 1)
	require.Equal(t, "api", body.Items[0].Name)
}

func TestProxyRouteInstanceFilter(t *testing.T) {
	filter, params := proxyRouteInstanceFilter([]string{"inst1", "inst2"})
	require.Equal(t, "(instance = {:instance0} || instance = {:instance1})", filter)
	require.Equal(t, map[string]any{"instance0": "inst1", "instance1": "inst2"}, params)
}

func TestProxyRouteInstanceFilterSingle(t *testing.T) {
	filter, params := proxyRouteInstanceFilter([]string{"inst1"})
	require.Equal(t, "(instance = {:instance0})", filter)
	require.Equal(t, map[string]any{"instance0": "inst1"}, params)
}
