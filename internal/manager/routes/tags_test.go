package routes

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

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	_ "github.com/onflux-tech/dockeeper/migrations"
)

type tagRouteFixture struct {
	app    *tests.TestApp
	token  string
	server *core.Record
	tag    *core.Record
}

func newTagRouteFixture(t *testing.T, presetName string) *tagRouteFixture {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	group, err := app.FindFirstRecordByFilter(
		constants.CollGroups,
		"name = {:name}",
		map[string]any{"name": presetName},
	)
	require.NoError(t, err)
	require.NotEmpty(t, group.GetStringSlice("capabilities"))

	return seedTagRouteFixture(t, app, group)
}

func newTagRouteFixtureWithCapabilities(t *testing.T, capabilities []string) *tagRouteFixture {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	group := core.NewRecord(mustCollection(t, app, constants.CollGroups))
	group.Set("name", "tag-route-group")
	group.Set("is_preset", false)
	group.Set("capabilities", capabilities)
	require.NoError(t, app.Save(group))

	return seedTagRouteFixture(t, app, group)
}

func seedTagRouteFixture(t *testing.T, app *tests.TestApp, group *core.Record) *tagRouteFixture {
	t.Helper()

	server := core.NewRecord(mustCollection(t, app, constants.CollServers))
	server.Set("name", "tag-route-server")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	tag := core.NewRecord(mustCollection(t, app, constants.CollTags))
	tag.Set("name", "db")
	tag.Set("color", "#3b82f6")
	tag.Set("resource_type", "server")
	tag.Set("resource_id", server.Id)
	require.NoError(t, app.Save(tag))

	user := core.NewRecord(mustCollection(t, app, constants.CollDkUsers))
	user.SetEmail("tag-route@example.com")
	user.SetPassword("password123")
	user.Set("enabled", true)
	require.NoError(t, app.Save(user))

	member := core.NewRecord(mustCollection(t, app, constants.CollGroupMembers))
	member.Set("group", group.Id)
	member.Set("user", user.Id)
	require.NoError(t, app.Save(member))

	token, err := user.NewStaticAuthToken(time.Hour)
	require.NoError(t, err)

	return &tagRouteFixture{app: app, token: token, server: server, tag: tag}
}

func tagRouteMux(t *testing.T, app core.App) http.Handler {
	t.Helper()

	tagSvc := services.NewTagService(app, store.NewTagStore(app))
	rbac := middleware.NewRBAC(store.NewRBACStore(app), store.NewAPIKeyStore(app))

	router, err := apis.NewRouter(app)
	require.NoError(t, err)

	serve := &core.ServeEvent{App: app, Router: router}
	err = app.OnServe().Trigger(serve, func(e *core.ServeEvent) error {
		RegisterTagRoutes(e, tagSvc, rbac)
		return e.Next()
	})
	require.NoError(t, err)

	mux, err := router.BuildMux()
	require.NoError(t, err)
	return mux
}

func performTagRequest(mux http.Handler, method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Authorization", token)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func tagApplyBody(name, serverID string) string {
	return `{"name":"` + name + `","color":"#22c55e","resource_type":"server","resource_id":"` + serverID + `"}`
}

func tagBulkBody(name, serverID string) string {
	return `{"tag":"` + name + `","resource_type":"server","resource_ids":["` + serverID + `"]}`
}

func TestTagRoutesViewerPresetCanListButNotMutate(t *testing.T) {
	fixture := newTagRouteFixture(t, "Viewers")
	mux := tagRouteMux(t, fixture.app)

	require.Equal(t, http.StatusOK, performTagRequest(
		mux, http.MethodGet, "/api/dk/tags?resource_type=server", fixture.token, "",
	).Code)
	require.Equal(t, http.StatusOK, performTagRequest(
		mux, http.MethodGet, "/api/dk/tags/names?resource_type=server", fixture.token, "",
	).Code)

	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodPost, "/api/dk/tags", fixture.token, tagApplyBody("cache", fixture.server.Id),
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodDelete, "/api/dk/tags/"+fixture.tag.Id, fixture.token, "",
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodPost, "/api/dk/tags/bulk", fixture.token, tagBulkBody("bulk", fixture.server.Id),
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodDelete, "/api/dk/tags/bulk", fixture.token, tagBulkBody("db", fixture.server.Id),
	).Code)
}

func TestTagRoutesOperatorAndAdministratorPresetsCanApplyAndRemove(t *testing.T) {
	for _, preset := range []string{"Operators", "Administrators"} {
		t.Run(preset, func(t *testing.T) {
			fixture := newTagRouteFixture(t, preset)
			mux := tagRouteMux(t, fixture.app)

			apply := performTagRequest(
				mux, http.MethodPost, "/api/dk/tags", fixture.token, tagApplyBody("cache", fixture.server.Id),
			)
			require.Equal(t, http.StatusCreated, apply.Code)

			remove := performTagRequest(
				mux, http.MethodDelete, "/api/dk/tags/"+fixture.tag.Id, fixture.token, "",
			)
			require.Equal(t, http.StatusOK, remove.Code)

			bulkApply := performTagRequest(
				mux, http.MethodPost, "/api/dk/tags/bulk", fixture.token, tagBulkBody("bulk", fixture.server.Id),
			)
			require.Equal(t, http.StatusOK, bulkApply.Code)
			var applied struct {
				Applied int `json:"applied"`
				Total   int `json:"total"`
			}
			require.NoError(t, json.Unmarshal(bulkApply.Body.Bytes(), &applied))
			require.Equal(t, 1, applied.Applied)
			require.Equal(t, 1, applied.Total)

			bulkRemove := performTagRequest(
				mux, http.MethodDelete, "/api/dk/tags/bulk", fixture.token, tagBulkBody("bulk", fixture.server.Id),
			)
			require.Equal(t, http.StatusOK, bulkRemove.Code)
			var removed struct {
				Removed int `json:"removed"`
				Total   int `json:"total"`
			}
			require.NoError(t, json.Unmarshal(bulkRemove.Body.Bytes(), &removed))
			require.Equal(t, 1, removed.Removed)
			require.Equal(t, 1, removed.Total)
		})
	}
}

func TestTagRoutesUseTagsViewNotContainersView(t *testing.T) {
	fixture := newTagRouteFixtureWithCapabilities(t, []string{constants.CapTagsView})
	mux := tagRouteMux(t, fixture.app)

	require.Equal(t, http.StatusOK, performTagRequest(
		mux, http.MethodGet, "/api/dk/tags?resource_type=server", fixture.token, "",
	).Code)
	require.Equal(t, http.StatusOK, performTagRequest(
		mux, http.MethodGet, "/api/dk/tags/names?resource_type=server", fixture.token, "",
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodPost, "/api/dk/tags", fixture.token, tagApplyBody("cache", fixture.server.Id),
	).Code)
}

func TestTagRoutesRejectContainerCapabilities(t *testing.T) {
	fixture := newTagRouteFixtureWithCapabilities(t, []string{
		constants.CapContainersView,
		constants.CapContainersManage,
	})
	mux := tagRouteMux(t, fixture.app)

	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodGet, "/api/dk/tags?resource_type=server", fixture.token, "",
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodGet, "/api/dk/tags/names?resource_type=server", fixture.token, "",
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodPost, "/api/dk/tags", fixture.token, tagApplyBody("cache", fixture.server.Id),
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodDelete, "/api/dk/tags/"+fixture.tag.Id, fixture.token, "",
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodPost, "/api/dk/tags/bulk", fixture.token, tagBulkBody("bulk", fixture.server.Id),
	).Code)
	require.Equal(t, http.StatusForbidden, performTagRequest(
		mux, http.MethodDelete, "/api/dk/tags/bulk", fixture.token, tagBulkBody("db", fixture.server.Id),
	).Code)
}
