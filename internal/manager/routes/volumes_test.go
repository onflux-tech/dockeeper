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
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	_ "github.com/onflux-tech/dockeeper/migrations"
)

type readGuardFixture struct {
	app     *tests.TestApp
	token   string
	volume  *core.Record
	network *core.Record
}

func newReadGuardFixture(t *testing.T, capabilities []string) *readGuardFixture {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	server := core.NewRecord(mustCollection(t, app, constants.CollServers))
	server.Set("name", "route-test-server")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	volume := core.NewRecord(mustCollection(t, app, constants.CollVolumes))
	volume.Set("server", server.Id)
	volume.Set("name", "route-test-volume")
	require.NoError(t, app.Save(volume))

	network := core.NewRecord(mustCollection(t, app, constants.CollNetworks))
	network.Set("server", server.Id)
	network.Set("network_id", "route-test-network")
	network.Set("name", "route-test-network")
	require.NoError(t, app.Save(network))

	user := core.NewRecord(mustCollection(t, app, constants.CollDkUsers))
	user.SetEmail("route-test@example.com")
	user.SetPassword("password123")
	user.Set("enabled", true)
	require.NoError(t, app.Save(user))

	group := core.NewRecord(mustCollection(t, app, constants.CollGroups))
	group.Set("name", "route-test-group")
	group.Set("is_preset", false)
	group.Set("capabilities", capabilities)
	require.NoError(t, app.Save(group))

	member := core.NewRecord(mustCollection(t, app, constants.CollGroupMembers))
	member.Set("group", group.Id)
	member.Set("user", user.Id)
	require.NoError(t, app.Save(member))

	token, err := user.NewStaticAuthToken(time.Hour)
	require.NoError(t, err)

	return &readGuardFixture{app: app, token: token, volume: volume, network: network}
}

func mustCollection(t *testing.T, app core.App, name string) *core.Collection {
	t.Helper()

	collection, err := app.FindCollectionByNameOrId(name)
	require.NoError(t, err)
	return collection
}

func readGuardMux(t *testing.T, app core.App) http.Handler {
	t.Helper()

	registry := channel.NewRegistry(app, events.NewBus())
	auditStore := store.NewAuditStore(app)
	volumeSvc := services.NewVolumeService(app, auditStore, registry, nil)
	cascadeSvc := services.NewCascadeService(app, auditStore, volumeSvc)
	networkSvc := services.NewNetworkService(app, auditStore, registry)
	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))

	router, err := apis.NewRouter(app)
	require.NoError(t, err)

	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterVolumeRoutes(e, volumeSvc, cascadeSvc, rbac)
		RegisterNetworkRoutes(e, networkSvc, rbac)
		return e.Next()
	})
	require.NoError(t, err)

	mux, err := router.BuildMux()
	require.NoError(t, err)
	return mux
}

func performAuthorizedRequest(mux http.Handler, method, path, token string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, nil)
	req.Header.Set("Authorization", token)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func TestCreateVolumeBodyBindsDriverOptions(t *testing.T) {
	var body createVolumeBody
	payload := `{"server_id":"srv1","name":"data","driver":"nfs","driver_opts":{"addr":"10.0.0.5","path":"/exports/data"}}`
	require.NoError(t, json.Unmarshal([]byte(payload), &body))

	assert.Equal(t, "srv1", body.ServerID)
	assert.Equal(t, "nfs", body.Driver)
	assert.Equal(t, map[string]string{"addr": "10.0.0.5", "path": "/exports/data"}, body.DriverOpts)
}

func TestVolumeInspectRequiresVolumesView(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapContainersView})

	rec := performAuthorizedRequest(
		readGuardMux(t, fixture.app),
		http.MethodGet,
		"/api/dk/volumes/"+fixture.volume.Id+"/inspect",
		fixture.token,
	)

	require.Equal(t, http.StatusForbidden, rec.Code)
}

func TestVolumeInspectPassesWithVolumesView(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapVolumesView})

	rec := performAuthorizedRequest(
		readGuardMux(t, fixture.app),
		http.MethodGet,
		"/api/dk/volumes/"+fixture.volume.Id+"/inspect",
		fixture.token,
	)

	require.Equal(t, http.StatusBadGateway, rec.Code)
}

func TestVolumeDeleteRequiresVolumesManage(t *testing.T) {
	fixture := newReadGuardFixture(t, []string{constants.CapVolumesView})

	rec := performAuthorizedRequest(
		readGuardMux(t, fixture.app),
		http.MethodDelete,
		"/api/dk/volumes/"+fixture.volume.Id,
		fixture.token,
	)

	require.Equal(t, http.StatusForbidden, rec.Code)
}
