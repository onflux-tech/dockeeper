package services

import (
	"errors"
	"fmt"
	"testing"
	"time"

	dockerregistry "github.com/docker/docker/api/types/registry"
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	"github.com/onflux-tech/dockeeper/internal/shared/crypto"
)

func newRegistryCredentialTestApp(t *testing.T) (*tests.TestApp, *core.Collection) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	col := core.NewBaseCollection(constants.CollRegistryCredentials)
	col.Fields.Add(
		&core.TextField{Name: "name", Required: true},
		&core.TextField{Name: "registry_host", Required: true},
		&core.TextField{Name: "config", Required: true},
		&core.DateField{Name: "updated"},
	)
	require.NoError(t, app.Save(col))
	return app, col
}

func saveRegistryCredential(t *testing.T, app core.App, col *core.Collection, host, username, password string, updated time.Time) *core.Record {
	t.Helper()

	encrypted, err := crypto.Encrypt(
		[]byte(fmt.Sprintf(`{"username":%q,"password":%q}`, username, password)),
		"test-key",
	)
	require.NoError(t, err)

	rec := core.NewRecord(col)
	rec.Set("name", host)
	rec.Set("registry_host", host)
	rec.Set("config", encrypted)
	rec.Set("updated", updated)
	require.NoError(t, app.Save(rec))
	return rec
}

func decodeCredential(t *testing.T, auth string) *dockerregistry.AuthConfig {
	t.Helper()

	cfg, err := dockerregistry.DecodeAuthConfig(auth)
	require.NoError(t, err)
	return cfg
}

func TestReloadRegistryCredentialsNormalizesHost(t *testing.T) {
	app, col := newRegistryCredentialTestApp(t)

	for _, host := range []string{"docker.io", "DOCKER.IO", "registry-1.docker.io"} {
		t.Run(host, func(t *testing.T) {
			records, err := app.FindRecordsByFilter(constants.CollRegistryCredentials, "", "", 0, 0)
			require.NoError(t, err)
			for _, rec := range records {
				require.NoError(t, app.Delete(rec))
			}

			saveRegistryCredential(t, app, col, host, "alice", "secret", time.Now())

			adapter := NewRegistryAdapter("test-key")
			ReloadRegistryCredentials(app, adapter)

			for _, imageRef := range []string{
				"user/repo",
				"docker.io/user/repo",
				"registry-1.docker.io/user/repo",
				"DOCKER.IO/user/repo",
			} {
				cfg := decodeCredential(t, adapter.AuthFor(imageRef))
				assert.Equal(t, "alice", cfg.Username, imageRef)
				assert.Equal(t, "secret", cfg.Password, imageRef)
			}
		})
	}
}

func TestReloadRegistryCredentialsReflectsUpdateAndDelete(t *testing.T) {
	app, col := newRegistryCredentialTestApp(t)
	adapter := NewRegistryAdapter("test-key")

	rec := saveRegistryCredential(t, app, col, "docker.io", "alice", "secret", time.Now())
	ReloadRegistryCredentials(app, adapter)
	require.NotEmpty(t, adapter.AuthFor("user/repo"))

	encrypted, err := crypto.Encrypt([]byte(`{"username":"bob","password":"new-secret"}`), "test-key")
	require.NoError(t, err)
	rec.Set("registry_host", "ghcr.io")
	rec.Set("config", encrypted)
	rec.Set("updated", time.Now())
	require.NoError(t, app.Save(rec))

	ReloadRegistryCredentials(app, adapter)
	assert.Empty(t, adapter.AuthFor("user/repo"))
	cfg := decodeCredential(t, adapter.AuthFor("ghcr.io/acme/app"))
	assert.Equal(t, "bob", cfg.Username)
	assert.Equal(t, "new-secret", cfg.Password)

	require.NoError(t, app.Delete(rec))
	ReloadRegistryCredentials(app, adapter)
	assert.Empty(t, adapter.AuthFor("ghcr.io/acme/app"))
}

type failingRegistryApp struct {
	core.App
}

func (failingRegistryApp) FindRecordsByFilter(any, string, string, int, int, ...dbx.Params) ([]*core.Record, error) {
	return nil, errors.New("database unavailable")
}

func TestReloadRegistryCredentialsFailsClosed(t *testing.T) {
	adapter := NewRegistryAdapter("test-key")
	adapter.SetCredentials(map[string]RegistryCredential{
		"registry-1.docker.io": {Username: "alice", Password: "secret"},
	})

	ReloadRegistryCredentials(failingRegistryApp{}, adapter)

	assert.Empty(t, adapter.AuthFor("user/repo"))
}

func TestReloadRegistryCredentialsNewestAliasWins(t *testing.T) {
	app, col := newRegistryCredentialTestApp(t)
	adapter := NewRegistryAdapter("test-key")

	saveRegistryCredential(t, app, col, "docker.io", "old", "old-secret", time.Now().Add(-time.Hour))
	saveRegistryCredential(t, app, col, "registry-1.docker.io", "new", "new-secret", time.Now())

	ReloadRegistryCredentials(app, adapter)

	cfg := decodeCredential(t, adapter.AuthFor("user/repo"))
	assert.Equal(t, "new", cfg.Username)
	assert.Equal(t, "new-secret", cfg.Password)
}
