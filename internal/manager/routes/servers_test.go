package routes

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func serverListMux(t *testing.T, app core.App) http.Handler {
	t.Helper()

	auditStore := store.NewAuditStore(app)
	cascadeSvc := services.NewCascadeService(app, auditStore, nil)
	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))

	router, err := apis.NewRouter(app)
	require.NoError(t, err)

	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterServerRoutes(e, app, auditStore, cascadeSvc, "0.10.0", rbac)
		return e.Next()
	})
	require.NoError(t, err)

	mux, err := router.BuildMux()
	require.NoError(t, err)
	return mux
}

func TestServerListRedactsEnrollmentToken(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapServersView})

	server := core.NewRecord(mustCollection(t, fixture.app, constants.CollServers))
	server.Set("name", "token-server")
	server.Set("hostname", "token-host")
	server.Set("status", "pending")
	server.Set("enrollment_token", "super-secret")
	require.NoError(t, fixture.app.Save(server))

	rec := performAuthorizedRequest(serverListMux(t, fixture.app), http.MethodGet, "/api/dk/servers", fixture.token)
	require.Equal(t, http.StatusOK, rec.Code)

	var items []map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &items))

	var found bool
	for _, item := range items {
		require.NotContains(t, item, "enrollment_token")
		if item["name"] == "token-server" {
			found = true
			require.Equal(t, server.Id, item["id"])
			require.Equal(t, "pending", item["status"])
		}
	}
	require.True(t, found)
}

func TestServerListRequiresServersView(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapContainersView})

	rec := performAuthorizedRequest(serverListMux(t, fixture.app), http.MethodGet, "/api/dk/servers", fixture.token)
	require.Equal(t, http.StatusForbidden, rec.Code)
}
