package routes

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func newProxyInstance(t *testing.T, app core.App, serverID, kind, source, appName string) *core.Record {
	t.Helper()

	instance := core.NewRecord(mustCollection(t, app, constants.CollProxyInstances))
	instance.Set("server", serverID)
	instance.Set("kind", kind)
	instance.Set("source", source)
	instance.Set("app", appName)
	instance.Set("status", "healthy")
	return instance
}

func saveProxyInstance(t *testing.T, app core.App, serverID, kind, source, appName string) *core.Record {
	t.Helper()

	instance := newProxyInstance(t, app, serverID, kind, source, appName)
	require.NoError(t, app.Save(instance))
	return instance
}

func saveProxyContainer(t *testing.T, app core.App, serverID, name, image, status string) *core.Record {
	t.Helper()

	container := core.NewRecord(mustCollection(t, app, constants.CollContainers))
	container.Set("server", serverID)
	container.Set("container_id", "id-"+name+"-"+serverID)
	container.Set("name", name)
	container.Set("image", image)
	container.Set("status", status)
	require.NoError(t, app.Save(container))
	return container
}

func TestProxyInstanceAppState(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapProxiesView})
	app := fixture.app
	serverID := fixture.server.Id

	saveProxyContainer(t, app, serverID, "gateway-running", "caddy:2", "running")
	saveProxyContainer(t, app, serverID, "gateway-exited", "caddy:2", "exited")
	saveProxyContainer(t, app, serverID, "gateway-dead", "caddy:2", "dead")
	saveProxyContainer(t, app, serverID, "gateway-created", "caddy:2", "created")
	saveProxyContainer(t, app, serverID, "gateway-stopped", "caddy:2", "stopped")
	saveProxyContainer(t, app, serverID, "gateway-paused", "caddy:2", "paused")
	saveProxyContainer(t, app, serverID, "gateway-restarting", "caddy:2", "restarting")
	saveProxyContainer(t, app, serverID, "gateway-removing", "caddy:2", "removing")
	saveProxyContainer(t, app, serverID, "/slashed", "caddy:2", "running")
	saveProxyContainer(t, app, fixture.other.Id, "only-elsewhere", "caddy:2", "running")

	saveSearchHostApp(t, app, serverID, "nginx.service", "running", "systemd")
	saveSearchHostApp(t, app, serverID, "haproxy.service", "stopped", "systemd")
	saveSearchHostApp(t, app, serverID, "envoy.service", "failed", "systemd")
	saveSearchHostApp(t, app, serverID, "caddy.service", "unknown", "systemd")
	saveSearchHostApp(t, app, serverID, "traefik-bin", "running", "process")
	saveSearchHostApp(t, app, serverID, "pm2-proxy", "running", "pm2")
	saveSearchHostApp(t, app, fixture.other.Id, "shared-name", "running", "systemd")

	cases := []struct {
		name     string
		kind     string
		source   string
		appName  string
		expected string
	}{
		{"docker running", "caddy", "docker", "gateway-running", "running"},
		{"docker exited", "caddy", "docker", "gateway-exited", "stopped"},
		{"docker dead", "caddy", "docker", "gateway-dead", "stopped"},
		{"docker created", "caddy", "docker", "gateway-created", "stopped"},
		{"docker stopped", "caddy", "docker", "gateway-stopped", "stopped"},
		{"docker paused", "caddy", "docker", "gateway-paused", "unknown"},
		{"docker restarting", "caddy", "docker", "gateway-restarting", "unknown"},
		{"docker removing", "caddy", "docker", "gateway-removing", "unknown"},
		{"docker name stored with a slash", "caddy", "docker", "slashed", "running"},
		{"docker missing container", "caddy", "docker", "absent", "unknown"},
		{"docker container on another server", "caddy", "docker", "only-elsewhere", "unknown"},
		{"systemd running", "nginx", "systemd", "nginx.service", "running"},
		{"systemd stopped", "haproxy", "systemd", "haproxy.service", "stopped"},
		{"systemd failed", "envoy", "systemd", "envoy.service", "stopped"},
		{"systemd unknown", "caddy", "systemd", "caddy.service", "unknown"},
		{"process running", "traefik", "process", "traefik-bin", "running"},
		{"host app missing", "nginx", "systemd", "absent.service", "unknown"},
		{"host app on another server", "nginx", "systemd", "shared-name", "unknown"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			instance := saveProxyInstance(t, app, serverID, tc.kind, tc.source, tc.appName)
			require.Equal(t, tc.expected, proxyInstanceAppState(app, instance))
		})
	}

	for _, source := range []string{"pm2", "kubernetes"} {
		t.Run("source outside the stored enum "+source, func(t *testing.T) {
			instance := newProxyInstance(t, app, serverID, "nginx", source, "pm2-proxy")
			require.Equal(t, "unknown", proxyInstanceAppState(app, instance))
		})
	}
}

type proxyTestContainer struct {
	name   string
	image  string
	status string
}

func TestProxyInstanceAppStateTraefikImageFallback(t *testing.T) {
	cases := []struct {
		name       string
		containers []proxyTestContainer
		kind       string
		appName    string
		expected   string
	}{
		{"single running traefik image", []proxyTestContainer{{"proj-traefik-1", "traefik:v3.2", "running"}}, "traefik", "traefik", "running"},
		{"single exited traefik image", []proxyTestContainer{{"proj-traefik-1", "traefik:v3.2", "exited"}}, "traefik", "traefik", "stopped"},
		{"two traefik images are ambiguous", []proxyTestContainer{{"edge-a", "traefik:v3", "running"}, {"edge-b", "docker.io/library/traefik:v2", "exited"}}, "traefik", "traefik", "unknown"},
		{"no traefik image", []proxyTestContainer{{"web", "nginx:latest", "running"}}, "traefik", "traefik", "unknown"},
		{"exact name wins over image", []proxyTestContainer{{"traefik", "custom/edge:1", "exited"}, {"other-edge", "traefik:v3", "running"}}, "traefik", "traefik", "stopped"},
		{"fallback is only for traefik", []proxyTestContainer{{"proj-nginx-1", "nginx:latest", "running"}}, "nginx", "nginx", "unknown"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fixture := newSearchFixture(t, []string{constants.CapProxiesView})
			for _, container := range tc.containers {
				saveProxyContainer(t, fixture.app, fixture.server.Id, container.name, container.image, container.status)
			}
			instance := saveProxyInstance(t, fixture.app, fixture.server.Id, tc.kind, "docker", tc.appName)
			require.Equal(t, tc.expected, proxyInstanceAppState(fixture.app, instance))
		})
	}
}

func TestProxyInstanceListReportsAppState(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapProxiesView})
	saveSearchHostApp(t, fixture.app, fixture.server.Id, "nginx.service", "stopped", "systemd")
	instance := saveProxyInstance(t, fixture.app, fixture.server.Id, "nginx", "systemd", "nginx.service")

	route := core.NewRecord(mustCollection(t, fixture.app, constants.CollProxyRoutes))
	route.Set("instance", instance.Id)
	route.Set("server", fixture.server.Id)
	route.Set("name", "legacy")
	route.Set("status", "unknown")
	require.NoError(t, fixture.app.Save(route))

	mux := proxyRoutesMux(t, fixture.app)

	rec := performAuthorizedRequest(mux, http.MethodGet, "/api/dk/proxies/instances?server="+fixture.server.Id, fixture.token)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var instances struct {
		Items []map[string]any `json:"items"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &instances))
	require.Len(t, instances.Items, 1)
	require.Equal(t, "stopped", instances.Items[0]["app_state"])
	require.EqualValues(t, 1, instances.Items[0]["routes_count"])

	rec = performAuthorizedRequest(mux, http.MethodGet, "/api/dk/proxies/routes?server="+fixture.server.Id, fixture.token)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var routes struct {
		Items []map[string]json.RawMessage `json:"items"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &routes))
	require.Len(t, routes.Items, 1)
	require.NotContains(t, routes.Items[0], "app_state")
	for _, field := range []string{"hosts", "paths", "upstreams", "middlewares"} {
		require.Contains(t, routes.Items[0], field)
		require.Equal(t, "null", string(routes.Items[0][field]), field)
	}
}

func saveRouteFor(t *testing.T, app core.App, serverID, instanceID, name string) {
	t.Helper()

	route := core.NewRecord(mustCollection(t, app, constants.CollProxyRoutes))
	route.Set("instance", instanceID)
	route.Set("server", serverID)
	route.Set("name", name)
	route.Set("status", "healthy")
	require.NoError(t, app.SaveNoValidate(route))
}

func TestProxyRoutesCarryTheirInstanceIdentity(t *testing.T) {
	fixture := newSearchFixture(t, []string{constants.CapProxiesView})
	serverID := fixture.server.Id

	instance := saveProxyInstance(t, fixture.app, serverID, "nginx", "systemd", "nginx.service")
	saveRouteFor(t, fixture.app, serverID, instance.Id, "shop")
	saveRouteFor(t, fixture.app, serverID, "gone00000000000", "orphan")

	rec := performAuthorizedRequest(proxyRoutesMux(t, fixture.app), http.MethodGet, "/api/dk/proxies/routes?server="+serverID, fixture.token)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var body struct {
		TotalItems int              `json:"totalItems"`
		Items      []map[string]any `json:"items"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, 2, body.TotalItems)

	byName := map[string]map[string]any{}
	for _, item := range body.Items {
		byName[item["name"].(string)] = item
	}
	require.Equal(t, "nginx", byName["shop"]["instance_kind"])
	require.Equal(t, "systemd", byName["shop"]["instance_source"])
	require.Equal(t, "nginx.service", byName["shop"]["instance_app"])
	require.Equal(t, "", byName["orphan"]["instance_kind"])
	require.Equal(t, "", byName["orphan"]["instance_source"])
	require.Equal(t, "", byName["orphan"]["instance_app"])
}

func dropCollectionField(t *testing.T, app core.App, collectionName, field string) {
	t.Helper()

	collection := mustCollection(t, app, collectionName)
	collection.Indexes = nil
	collection.Fields.RemoveByName(field)
	require.NoError(t, app.Save(collection))
}

func TestProxyInstanceAppStateIsUnknownWhenALookupFails(t *testing.T) {
	cases := []struct {
		name       string
		kind       string
		source     string
		appName    string
		collection string
		field      string
	}{
		{"host app lookup", "nginx", "systemd", "nginx.service", constants.CollHostApps, "name"},
		{"container lookup", "traefik", "docker", "proxy", constants.CollContainers, "name"},
		{"traefik image lookup", "traefik", "docker", "absent", constants.CollContainers, "image"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fixture := newSearchFixture(t, []string{constants.CapProxiesView})
			serverID := fixture.server.Id
			saveProxyContainer(t, fixture.app, serverID, "edge", "traefik:v3", "running")
			saveSearchHostApp(t, fixture.app, serverID, "nginx.service", "running", "systemd")
			instance := saveProxyInstance(t, fixture.app, serverID, tc.kind, tc.source, tc.appName)

			dropCollectionField(t, fixture.app, tc.collection, tc.field)

			require.Equal(t, "unknown", proxyInstanceAppState(fixture.app, instance))
		})
	}
}
