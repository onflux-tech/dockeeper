package routes

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

type serverResourceFixture struct {
	*readGuardFixture
	mux      http.Handler
	serverID string
}

func newServerResourceFixture(t *testing.T, capabilities ...string) *serverResourceFixture {
	t.Helper()

	base := newReadGuardFixture(t, capabilities)
	app := base.app
	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))
	router, err := apis.NewRouter(app)
	require.NoError(t, err)
	serve := &core.ServeEvent{App: app, Router: router}
	require.NoError(t, app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterServerResourceRoutes(e, app, rbac)
		return e.Next()
	}))
	mux, err := router.BuildMux()
	require.NoError(t, err)
	return &serverResourceFixture{readGuardFixture: base, mux: mux, serverID: base.volume.GetString("server")}
}

func (f *serverResourceFixture) seed(t *testing.T, collection string, data map[string]any) *core.Record {
	t.Helper()

	record := core.NewRecord(mustCollection(t, f.app, collection))
	for key, value := range data {
		record.Set(key, value)
	}
	require.NoError(t, f.app.Save(record))
	return record
}

func (f *serverResourceFixture) get(t *testing.T, resource string, target any) int {
	t.Helper()

	res := performAuthorizedRequest(f.mux, http.MethodGet, "/api/dk/servers/"+f.serverID+"/"+resource, f.token)
	if res.Code == http.StatusOK && target != nil {
		require.NoError(t, json.Unmarshal(res.Body.Bytes(), target))
	}
	return res.Code
}

func TestServerResourceRoutesRequireTheirCapability(t *testing.T) {
	cases := map[string]string{
		"containers": constants.CapContainersView,
		"inventory":  constants.CapHostAppsView,
		"disk":       constants.CapServersView,
	}
	for resource, capability := range cases {
		t.Run(resource, func(t *testing.T) {
			allowed := newServerResourceFixture(t, capability)
			require.Equal(t, http.StatusOK, allowed.get(t, resource, nil))
			res := performAuthorizedRequest(allowed.mux, http.MethodGet, "/api/dk/servers/missing00000000/"+resource, allowed.token)
			require.Equal(t, http.StatusNotFound, res.Code, res.Body.String())

			denied := newServerResourceFixture(t, constants.CapVolumesView)
			require.Equal(t, http.StatusForbidden, denied.get(t, resource, nil))
		})
	}
}

func TestServerContainersExposeOnlyListedFields(t *testing.T) {
	f := newServerResourceFixture(t, constants.CapContainersView)
	for _, name := range []string{"web", "api"} {
		f.seed(t, constants.CollContainers, map[string]any{
			"server": f.serverID, "container_id": name + "00000000", "name": name, "image": "nginx:1.27",
			"status": "running", "env_vars": []string{"SECRET=1"}, "labels": map[string]string{"a": "b"},
			"command": "nginx -g", "ports": map[string]any{"80/tcp": []any{}},
			"networks": map[string]any{"proxy": map[string]any{}}, "compose_project": "edge",
		})
	}

	var body struct {
		Items []map[string]any `json:"items"`
	}
	require.Equal(t, http.StatusOK, f.get(t, "containers", &body))

	require.Len(t, body.Items, 2)
	require.Equal(t, "api", body.Items[0]["name"])
	require.Equal(t, "edge", body.Items[0]["compose_project"])
	require.Equal(t, map[string]any{"proxy": map[string]any{}}, body.Items[0]["networks"])
	keys := make([]string, 0, len(body.Items[0]))
	for key := range body.Items[0] {
		keys = append(keys, key)
	}
	require.ElementsMatch(t, []string{
		"id", "server", "container_id", "name", "image", "status", "ports", "volumes", "networks",
		"compose_project", "compose_service",
	}, keys)
}

func TestServerInventoryListsAppsAndProcessesByCPU(t *testing.T) {
	f := newServerResourceFixture(t, constants.CapHostAppsView)
	f.seed(t, constants.CollHostApps, map[string]any{"server": f.serverID, "source": "systemd", "name": "nginx.service", "status": "running"})
	for pid, cpu := range map[int]float64{10: 0.2, 11: 4.5, 12: 1.1} {
		f.seed(t, constants.CollHostProcesses, map[string]any{"server": f.serverID, "pid": pid, "name": "node", "cpu_percent": cpu})
	}

	var body struct {
		Apps      []map[string]any `json:"apps"`
		Processes []map[string]any `json:"processes"`
	}
	require.Equal(t, http.StatusOK, f.get(t, "inventory", &body))

	require.Len(t, body.Apps, 1)
	require.Equal(t, "nginx.service", body.Apps[0]["name"])
	require.Len(t, body.Processes, 3)
	require.Equal(t, float64(11), body.Processes[0]["pid"])
	require.Equal(t, float64(10), body.Processes[2]["pid"])
}

func TestServerDiskReportsPartitionsAndRates(t *testing.T) {
	f := newServerResourceFixture(t, constants.CapServersView)
	start := time.Now().UTC().Add(-5 * time.Minute).Truncate(time.Minute)
	sample := func(offset time.Duration, read float64, partitions any) {
		stamp, err := types.ParseDateTime(start.Add(offset))
		require.NoError(t, err)
		f.seed(t, constants.CollServerMetricsRaw, map[string]any{
			"server": f.serverID, "timestamp": stamp, "disk_io_read": read, "disk_io_write": read / 2,
			"partitions": partitions,
		})
	}
	sample(0, 500, []map[string]any{{"mountpoint": "/old"}})
	sample(10*time.Second, 1000, []map[string]any{{"mountpoint": "/"}})
	sample(20*time.Second, 3000, nil)
	stale, err := types.ParseDateTime(time.Now().UTC().Add(-2 * time.Hour))
	require.NoError(t, err)
	f.seed(t, constants.CollServerMetricsRaw, map[string]any{"server": f.serverID, "timestamp": stale, "disk_io_read": 9})

	var body struct {
		Partitions []map[string]any    `json:"partitions"`
		SampledAt  string              `json:"sampled_at"`
		IO         []services.DiskRate `json:"io"`
	}
	require.Equal(t, http.StatusOK, f.get(t, "disk", &body))

	require.Equal(t, []map[string]any{{"mountpoint": "/"}}, body.Partitions)
	require.Equal(t, start.Add(10*time.Second).Format(time.RFC3339), body.SampledAt)
	require.Equal(t, []services.DiskRate{{At: start.Format(time.RFC3339), ReadBytesPerSec: 200, WriteBytesPerSec: 100}}, body.IO)
}

func TestListImagesReportsCreationAndContainerCount(t *testing.T) {
	f := newResourceCommandFixture(t, nil)
	image := f.seedImage(t, "87c02fd58f47", true)
	image.Set("image_created_at", "2026-11-01 10:00:00.000Z")
	require.NoError(t, f.app.Save(image))
	for _, name := range []string{"one", "two"} {
		container := core.NewRecord(mustCollection(t, f.app, constants.CollContainers))
		container.Set("server", f.serverID)
		container.Set("container_id", name+"000000000")
		container.Set("name", name)
		container.Set("image", "repo:tag")
		container.Set("status", "running")
		require.NoError(t, f.app.Save(container))
	}

	res := f.do(http.MethodGet, "/api/dk/images", "")

	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	var items []map[string]any
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &items))
	require.Len(t, items, 1)
	require.Equal(t, "2026-11-01 10:00:00.000Z", items[0]["image_created_at"])
	require.Equal(t, float64(2), items[0]["containers"])
}
