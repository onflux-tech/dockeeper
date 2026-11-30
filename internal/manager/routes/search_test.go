package routes

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

type searchFixture struct {
	app    *tests.TestApp
	token  string
	user   *core.Record
	server *core.Record
	other  *core.Record
}

func newSearchFixture(t *testing.T, capabilities []string) *searchFixture {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	server := core.NewRecord(mustCollection(t, app, constants.CollServers))
	server.Set("name", "search-server-a")
	server.Set("hostname", "a.internal")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	other := core.NewRecord(mustCollection(t, app, constants.CollServers))
	other.Set("name", "search-server-b")
	other.Set("hostname", "b.internal")
	other.Set("status", "online")
	require.NoError(t, app.Save(other))

	user := core.NewRecord(mustCollection(t, app, constants.CollDkUsers))
	user.SetEmail("search-test@example.com")
	user.SetPassword("password123")
	user.Set("enabled", true)
	require.NoError(t, app.Save(user))

	group := core.NewRecord(mustCollection(t, app, constants.CollGroups))
	group.Set("name", "search-test-group")
	group.Set("is_preset", false)
	group.Set("capabilities", capabilities)
	require.NoError(t, app.Save(group))

	member := core.NewRecord(mustCollection(t, app, constants.CollGroupMembers))
	member.Set("group", group.Id)
	member.Set("user", user.Id)
	require.NoError(t, app.Save(member))

	token, err := user.NewStaticAuthToken(time.Hour)
	require.NoError(t, err)

	return &searchFixture{app: app, token: token, user: user, server: server, other: other}
}

func searchMux(t *testing.T, app core.App) http.Handler {
	t.Helper()

	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))
	router, err := apis.NewRouter(app)
	require.NoError(t, err)

	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterSearchRoutes(e, app, rbac)
		return e.Next()
	})
	require.NoError(t, err)

	mux, err := router.BuildMux()
	require.NoError(t, err)
	return mux
}

func performRequestWithHeaders(mux http.Handler, path string, headers map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	for name, value := range headers {
		req.Header.Set(name, value)
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func decodeSearchResponse(t *testing.T, rec *httptest.ResponseRecorder) searchResponse {
	t.Helper()

	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var body searchResponse
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	return body
}

func findSearchGroup(t *testing.T, body searchResponse, entityType string) searchResultGroup {
	t.Helper()

	for _, group := range body.Groups {
		if group.Type == entityType {
			return group
		}
	}
	t.Fatalf("search group %q not found in %+v", entityType, body.Groups)
	return searchResultGroup{}
}

func saveSearchHostApp(t *testing.T, app core.App, serverID, name, status, source string) *core.Record {
	t.Helper()

	record := core.NewRecord(mustCollection(t, app, constants.CollHostApps))
	record.Set("server", serverID)
	record.Set("name", name)
	record.Set("status", status)
	record.Set("source", source)
	require.NoError(t, app.Save(record))
	return record
}

func saveSearchProxyRoute(t *testing.T, app core.App, serverID, name string, hosts []string, status string) *core.Record {
	t.Helper()

	instance := core.NewRecord(mustCollection(t, app, constants.CollProxyInstances))
	instance.Set("server", serverID)
	instance.Set("kind", "nginx")
	instance.Set("source", "systemd")
	instance.Set("app", name)
	require.NoError(t, app.Save(instance))

	route := core.NewRecord(mustCollection(t, app, constants.CollProxyRoutes))
	route.Set("instance", instance.Id)
	route.Set("server", serverID)
	route.Set("name", name)
	route.Set("hosts", hosts)
	route.Set("status", status)
	require.NoError(t, app.Save(route))
	return route
}

func TestGlobalSearchFindsHostApp(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView, constants.CapHostAppsView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "nginx", "running", "systemd")

	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, "/api/dk/search?q=nginx", fixture.token)
	body := decodeSearchResponse(t, rec)

	group := findSearchGroup(t, body, "host_apps")
	require.Equal(t, "Applications", group.Label)
	require.Equal(t, 1, group.Total)
	require.Len(t, group.Items, 1)
	require.Equal(t, "nginx", group.Items[0].Name)
	require.Equal(t, "running · systemd", group.Items[0].Subtitle)
}

func TestGlobalSearchFindsProxyRoute(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView, constants.CapProxiesView})
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "api", []string{"api.example.com"}, "healthy")

	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, "/api/dk/search?q=example", fixture.token)
	body := decodeSearchResponse(t, rec)

	group := findSearchGroup(t, body, "proxy_routes")
	require.Equal(t, "Proxy Routes", group.Label)
	require.Equal(t, 1, group.Total)
	require.Len(t, group.Items, 1)
	require.Equal(t, "api", group.Items[0].Name)
	require.Equal(t, "api.example.com · healthy", group.Items[0].Subtitle)
}

func TestGlobalSearchOmitsGroupsWithoutCapability(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "example-app", "running", "systemd")
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "example", []string{"example.com"}, "healthy")

	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, "/api/dk/search?q=example", fixture.token)
	body := decodeSearchResponse(t, rec)

	require.Empty(t, body.Groups)
}

func TestGlobalSearchSuperuserSeesAllGroups(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "example-app", "running", "systemd")
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "example", []string{"example.com"}, "healthy")

	superuser := core.NewRecord(mustCollection(t, fixture.app, core.CollectionNameSuperusers))
	superuser.SetEmail("search-root@example.com")
	superuser.SetPassword("password123")
	require.NoError(t, fixture.app.Save(superuser))
	token, err := superuser.NewStaticAuthToken(time.Hour)
	require.NoError(t, err)

	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, "/api/dk/search?q=example", token)
	body := decodeSearchResponse(t, rec)

	findSearchGroup(t, body, "host_apps")
	findSearchGroup(t, body, "proxy_routes")
}

func TestGlobalSearchAPIKeyUsesContextCapabilities(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView, constants.CapHostAppsView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "example-app", "running", "systemd")
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "example", []string{"example.com"}, "healthy")

	key, _, err := store.NewAPIKeyStore(fixture.app).Create(
		"search-test",
		fixture.user.Id,
		[]string{constants.CapContainersView, constants.CapHostAppsView},
		nil,
	)
	require.NoError(t, err)

	rec := performRequestWithHeaders(searchMux(t, fixture.app), "/api/dk/search?q=example", map[string]string{
		"X-API-Key": key,
	})
	body := decodeSearchResponse(t, rec)

	findSearchGroup(t, body, "host_apps")
	for _, group := range body.Groups {
		require.NotEqual(t, "proxy_routes", group.Type)
	}
}

func TestGlobalSearchHostAppHrefEscapesName(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView, constants.CapHostAppsView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "my nginx", "running", "systemd")

	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, "/api/dk/search?q=nginx", fixture.token)
	body := decodeSearchResponse(t, rec)

	group := findSearchGroup(t, body, "host_apps")
	require.Len(t, group.Items, 1)
	require.Equal(t, "/apps?search=my+nginx", group.Items[0].Href)
}

func TestGlobalSearchServerScopeFiltersResults(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView, constants.CapHostAppsView, constants.CapProxiesView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "search-alpha", "running", "systemd")
	saveSearchHostApp(t, fixture.app, fixture.other.Id, "search-beta", "running", "systemd")
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "route-alpha", []string{"search-alpha.example.com"}, "healthy")
	saveSearchProxyRoute(t, fixture.app, fixture.other.Id, "route-beta", []string{"search-beta.example.com"}, "healthy")

	path := "/api/dk/search?q=search&server=" + fixture.server.Id
	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, path, fixture.token)
	body := decodeSearchResponse(t, rec)

	hostApps := findSearchGroup(t, body, "host_apps")
	require.Equal(t, 1, hostApps.Total)
	require.Len(t, hostApps.Items, 1)
	require.Equal(t, "search-alpha", hostApps.Items[0].Name)
	require.Equal(t, "/apps?search=search-alpha&server="+fixture.server.Id, hostApps.Items[0].Href)
	require.Equal(t, "/apps?search=search&server="+fixture.server.Id, hostApps.ViewAllHref)

	routes := findSearchGroup(t, body, "proxy_routes")
	require.Equal(t, 1, routes.Total)
	require.Len(t, routes.Items, 1)
	require.Equal(t, "route-alpha", routes.Items[0].Name)
	require.Equal(t, "/proxies?search=route-alpha&server="+fixture.server.Id, routes.Items[0].Href)
	require.Equal(t, "/proxies?search=search&server="+fixture.server.Id, routes.ViewAllHref)

	for _, group := range body.Groups {
		require.NotEqual(t, "servers", group.Type)
	}
}

func TestGlobalSearchEmptyServerIsUnscoped(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView, constants.CapHostAppsView, constants.CapProxiesView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "search-alpha", "running", "systemd")
	saveSearchHostApp(t, fixture.app, fixture.other.Id, "search-beta", "running", "systemd")
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "route-alpha", []string{"search-alpha.example.com"}, "healthy")
	saveSearchProxyRoute(t, fixture.app, fixture.other.Id, "route-beta", []string{"search-beta.example.com"}, "healthy")

	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, "/api/dk/search?q=search&server=", fixture.token)
	body := decodeSearchResponse(t, rec)

	require.Equal(t, 2, findSearchGroup(t, body, "host_apps").Total)
	require.Equal(t, 2, findSearchGroup(t, body, "proxy_routes").Total)
}

func TestGlobalSearchUnknownServerReturnsNotFound(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView})

	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, "/api/dk/search?q=search&server=missing", fixture.token)
	require.Equal(t, http.StatusNotFound, rec.Code, rec.Body.String())

	var body map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, "server not found", body["error"])
}

func saveSearchScopedRecords(t *testing.T, app core.App, serverID, suffix string) {
	t.Helper()

	container := core.NewRecord(mustCollection(t, app, constants.CollContainers))
	container.Set("server", serverID)
	container.Set("container_id", "search-container-"+suffix)
	container.Set("name", "search-container-"+suffix)
	container.Set("image", "search-image:latest")
	container.Set("status", "running")
	require.NoError(t, app.Save(container))

	image := core.NewRecord(mustCollection(t, app, constants.CollImages))
	image.Set("server", serverID)
	image.Set("image_id", "search-image-"+suffix)
	image.Set("tags", []string{"search-image-" + suffix})
	require.NoError(t, app.Save(image))

	volume := core.NewRecord(mustCollection(t, app, constants.CollVolumes))
	volume.Set("server", serverID)
	volume.Set("name", "search-volume-"+suffix)
	require.NoError(t, app.Save(volume))

	network := core.NewRecord(mustCollection(t, app, constants.CollNetworks))
	network.Set("server", serverID)
	network.Set("network_id", "search-network-"+suffix)
	network.Set("name", "search-network-"+suffix)
	require.NoError(t, app.Save(network))

	stack := core.NewRecord(mustCollection(t, app, constants.CollComposeStacks))
	stack.Set("server", serverID)
	stack.Set("name", "search-stack-"+suffix)
	stack.Set("status", "running")
	require.NoError(t, app.Save(stack))

	traefikRoute := core.NewRecord(mustCollection(t, app, constants.CollTraefikRoutes))
	traefikRoute.Set("server", serverID)
	traefikRoute.Set("name", "search-traefik-"+suffix)
	traefikRoute.Set("rule", "Host(`search-"+suffix+".example.com`)")
	require.NoError(t, app.Save(traefikRoute))
}

func TestGlobalSearchServerScopeCoversEveryScopedGroup(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapContainersView, constants.CapHostAppsView, constants.CapProxiesView})
	saveSearchScopedRecords(t, fixture.app, fixture.server.Id, "alpha")
	saveSearchScopedRecords(t, fixture.app, fixture.other.Id, "beta")
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "search-app-alpha", "running", "systemd")
	saveSearchHostApp(t, fixture.app, fixture.other.Id, "search-app-beta", "running", "systemd")
	saveSearchProxyRoute(t, fixture.app, fixture.server.Id, "route-alpha", []string{"search-alpha.example.com"}, "healthy")
	saveSearchProxyRoute(t, fixture.app, fixture.other.Id, "route-beta", []string{"search-beta.example.com"}, "healthy")

	path := "/api/dk/search?q=search&server=" + fixture.server.Id
	rec := performAuthorizedRequest(searchMux(t, fixture.app), http.MethodGet, path, fixture.token)
	body := decodeSearchResponse(t, rec)

	expected := map[string]string{
		"containers":     "search-container-alpha",
		"host_apps":      "search-app-alpha",
		"volumes":        "search-volume-alpha",
		"networks":       "search-network-alpha",
		"compose_stacks": "search-stack-alpha",
		"traefik_routes": "search-traefik-alpha",
		"proxy_routes":   "route-alpha",
	}
	for entityType, name := range expected {
		group := findSearchGroup(t, body, entityType)
		require.Equal(t, 1, group.Total, entityType)
		require.Len(t, group.Items, 1, entityType)
		require.Equal(t, name, group.Items[0].Name, entityType)
	}

	images := findSearchGroup(t, body, "images")
	require.Equal(t, 1, images.Total)
	require.Len(t, images.Items, 1)
}
