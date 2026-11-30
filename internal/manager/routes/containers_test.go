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

func createContainer(t *testing.T, app core.App, serverID, dockerID, name, status string) *core.Record {
	t.Helper()

	container := core.NewRecord(mustCollection(t, app, constants.CollContainers))
	container.Set("server", serverID)
	container.Set("container_id", dockerID)
	container.Set("name", name)
	container.Set("image", "nginx:latest")
	container.Set("status", status)
	require.NoError(t, app.Save(container))
	return container
}

func containerSummaryMux(t *testing.T, app core.App) http.Handler {
	t.Helper()

	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))
	router, err := apis.NewRouter(app)
	require.NoError(t, err)

	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterContainerRoutes(e, nil, nil, rbac)
		return e.Next()
	})
	require.NoError(t, err)

	mux, err := router.BuildMux()
	require.NoError(t, err)
	return mux
}

func TestBuildContainerSummary(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapContainersView})
	serverA := fixture.volume.GetString("server")

	serverB := core.NewRecord(mustCollection(t, fixture.app, constants.CollServers))
	serverB.Set("name", "route-test-server-b")
	serverB.Set("status", "online")
	require.NoError(t, fixture.app.Save(serverB))

	containerA1 := createContainer(t, fixture.app, serverA, "docker-a1", "web", "running")
	containerA2 := createContainer(t, fixture.app, serverA, "docker-a2", "api", "running")
	containerB1 := createContainer(t, fixture.app, serverB.Id, "docker-b1", "db", "exited")

	summary := buildContainerSummary([]*core.Record{containerA1, containerA2, containerB1})

	require.Equal(t, 3, summary.Total)
	require.Equal(t, 2, summary.Running)
	require.Equal(t, 1, summary.Stopped)
	require.Equal(t, 2, summary.ByServer[serverA])
	require.Equal(t, 1, summary.ByServer[serverB.Id])
	require.Equal(t, serverA, summary.ServerByContainer["docker-a1"])
	require.Equal(t, serverA, summary.ServerByContainer[containerA1.Id])
	require.Equal(t, serverB.Id, summary.ServerByContainer["docker-b1"])
}

func TestContainerSummaryRequiresContainersView(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapContainersView})
	serverID := fixture.volume.GetString("server")
	createContainer(t, fixture.app, serverID, "docker-1", "web", "running")

	rec := performAuthorizedRequest(
		containerSummaryMux(t, fixture.app),
		http.MethodGet,
		"/api/dk/containers/summary",
		fixture.token,
	)

	require.Equal(t, http.StatusOK, rec.Code)

	var body containerSummary
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, 1, body.Total)
	require.Equal(t, 1, body.Running)
	require.Equal(t, serverID, body.ServerByContainer["docker-1"])
}

func TestContainerSummaryForbiddenWithoutCapability(t *testing.T) {
	// groups.capabilities is required JSON; use an unrelated capability, not nil/empty.
	fixture := newReadGuardFixture(t, []string{constants.CapServersView})

	rec := performAuthorizedRequest(
		containerSummaryMux(t, fixture.app),
		http.MethodGet,
		"/api/dk/containers/summary",
		fixture.token,
	)

	require.Equal(t, http.StatusForbidden, rec.Code)
}
