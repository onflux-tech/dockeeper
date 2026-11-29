package routes

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	_ "github.com/onflux-tech/dockeeper/migrations"
)

func newUpdateRouteApp(t *testing.T) (*tests.TestApp, *services.UpdateOrchestrator) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	orch := services.NewUpdateOrchestrator(app, services.NewRegistryAdapter(""), channel.NewRegistry(app, nil), nil, nil)
	return app, orch
}

func updateRouteServer(t *testing.T, app *tests.TestApp) *core.Record {
	t.Helper()

	col, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	server := core.NewRecord(col)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))
	return server
}

func updateRouteContainer(t *testing.T, app *tests.TestApp, serverID string) *core.Record {
	t.Helper()

	col, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)
	container := core.NewRecord(col)
	container.Set("server", serverID)
	container.Set("container_id", "docker-a")
	container.Set("name", "app")
	container.Set("image", "repo:a")
	container.Set("status", "running")
	require.NoError(t, app.Save(container))
	return container
}

func TestUpdateHistoryReturnsDigestsAndOrigin(t *testing.T) {
	app, orch := newUpdateRouteApp(t)
	history, err := app.FindCollectionByNameOrId("update_history")
	require.NoError(t, err)

	server := updateRouteServer(t, app)
	currentContainer := updateRouteContainer(t, app, server.Id)
	legacyContainer := updateRouteContainer(t, app, server.Id)

	current := core.NewRecord(history)
	current.Set("container", currentContainer.Id)
	current.Set("server", server.Id)
	current.Set("old_image", "repo:1")
	current.Set("new_image", "repo:1")
	current.Set("old_digest", "sha256:old")
	current.Set("new_digest", "sha256:new")
	current.Set("origin", "auto")
	current.Set("status", "success")
	current.Set("started_at", time.Now().UTC())
	require.NoError(t, app.Save(current))

	legacy := core.NewRecord(history)
	legacy.Set("container", legacyContainer.Id)
	legacy.Set("server", server.Id)
	legacy.Set("old_image", "repo:1")
	legacy.Set("new_image", "repo:1")
	legacy.Set("status", "failed")
	legacy.Set("started_at", time.Now().UTC())
	require.NoError(t, app.Save(legacy))

	req := httptest.NewRequest(http.MethodGet, "/api/dk/updates/history", nil)
	res := httptest.NewRecorder()
	e := &core.RequestEvent{App: app}
	e.Request = req
	e.Response = res
	require.NoError(t, handleUpdateHistory(e, orch))
	require.Equal(t, http.StatusOK, res.Code)

	var rows []map[string]any
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &rows))
	require.Len(t, rows, 2)

	byID := make(map[string]map[string]any, len(rows))
	for _, row := range rows {
		id, ok := row["id"].(string)
		require.True(t, ok)
		byID[id] = row
	}

	assert.Equal(t, "sha256:old", byID[current.Id]["old_digest"])
	assert.Equal(t, "sha256:new", byID[current.Id]["new_digest"])
	assert.Equal(t, "auto", byID[current.Id]["origin"])
	assert.Equal(t, "", byID[legacy.Id]["old_digest"])
	assert.Equal(t, "", byID[legacy.Id]["new_digest"])
	assert.Equal(t, "", byID[legacy.Id]["origin"])
}

func TestApplyUpdateRecordsManualOrigin(t *testing.T) {
	app, orch := newUpdateRouteApp(t)
	server := updateRouteServer(t, app)
	container := updateRouteContainer(t, app, server.Id)

	req := httptest.NewRequest(http.MethodPost, "/api/dk/updates/"+container.Id+"/apply", nil)
	req.SetPathValue("containerId", container.Id)
	res := httptest.NewRecorder()
	e := &core.RequestEvent{App: app}
	e.Request = req
	e.Response = res
	require.NoError(t, handleApplyUpdate(e, orch))
	require.Equal(t, http.StatusInternalServerError, res.Code)

	rows, err := app.FindRecordsByFilter("update_history", "container = {:id}", "", 0, 0, map[string]any{"id": container.Id})
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, "manual", rows[0].GetString("origin"))
	assert.Equal(t, "failed", rows[0].GetString("status"))
}
