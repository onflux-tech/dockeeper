package routes

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	dockerregistry "github.com/docker/docker/api/types/registry"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func newRegistryCredentialRouteApp(t *testing.T) *tests.TestApp {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	if _, err := app.FindCollectionByNameOrId(constants.CollRegistryCredentials); err == nil {
		return app
	}

	col := core.NewBaseCollection(constants.CollRegistryCredentials)
	col.Fields.Add(
		&core.TextField{Name: "name", Required: true},
		&core.TextField{Name: "registry_host", Required: true},
		&core.TextField{Name: "config", Required: true},
		&core.AutodateField{Name: "created", OnCreate: true},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	require.NoError(t, app.Save(col))
	return app
}

func newRegistryCredentialRequestEvent(app core.App, req *http.Request, rec *httptest.ResponseRecorder) *core.RequestEvent {
	e := &core.RequestEvent{App: app}
	e.Request = req
	e.Response = rec
	return e
}

func TestRegistryCredentialRoutesReloadCache(t *testing.T) {
	app := newRegistryCredentialRouteApp(t)
	adapter := services.NewRegistryAdapter("test-key")

	createReq := httptest.NewRequest(
		http.MethodPost,
		"/api/dk/registry-credentials",
		strings.NewReader(`{"name":"Docker Hub","registry_host":"docker.io","username":"alice","password":"secret"}`),
	)
	createRes := httptest.NewRecorder()
	createEvent := newRegistryCredentialRequestEvent(app, createReq, createRes)
	require.NoError(t, handleCreateRegistryCredential(createEvent, app, "test-key", adapter))
	require.Equal(t, http.StatusCreated, createRes.Code)

	cfg, err := dockerregistry.DecodeAuthConfig(adapter.AuthFor("user/repo"))
	require.NoError(t, err)
	assert.Equal(t, "alice", cfg.Username)
	assert.Equal(t, "secret", cfg.Password)

	var created map[string]any
	require.NoError(t, json.Unmarshal(createRes.Body.Bytes(), &created))
	id, ok := created["id"].(string)
	require.True(t, ok)
	require.NotEmpty(t, id)

	updateReq := httptest.NewRequest(
		http.MethodPut,
		"/api/dk/registry-credentials/"+id,
		strings.NewReader(`{"registry_host":"ghcr.io","username":"bob","password":"new-secret"}`),
	)
	updateReq.SetPathValue("id", id)
	updateRes := httptest.NewRecorder()
	updateEvent := newRegistryCredentialRequestEvent(app, updateReq, updateRes)
	require.NoError(t, handleUpdateRegistryCredential(updateEvent, app, "test-key", adapter))
	require.Equal(t, http.StatusOK, updateRes.Code)

	assert.Empty(t, adapter.AuthFor("user/repo"))
	cfg, err = dockerregistry.DecodeAuthConfig(adapter.AuthFor("ghcr.io/acme/app"))
	require.NoError(t, err)
	assert.Equal(t, "bob", cfg.Username)
	assert.Equal(t, "new-secret", cfg.Password)

	deleteReq := httptest.NewRequest(http.MethodDelete, "/api/dk/registry-credentials/"+id, nil)
	deleteReq.SetPathValue("id", id)
	deleteRes := httptest.NewRecorder()
	deleteEvent := newRegistryCredentialRequestEvent(app, deleteReq, deleteRes)
	require.NoError(t, handleDeleteRegistryCredential(deleteEvent, app, adapter))
	require.Equal(t, http.StatusOK, deleteRes.Code)
	assert.Empty(t, adapter.AuthFor("ghcr.io/acme/app"))
}
