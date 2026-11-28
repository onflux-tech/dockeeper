package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
)

func newUpdateTestApp(t *testing.T) (*tests.TestApp, *UpdateOrchestrator) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := core.NewBaseCollection("servers")
	servers.Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
	)
	require.NoError(t, app.Save(servers))

	containers := core.NewBaseCollection("containers")
	containers.Fields.Add(
		&core.TextField{Name: "server"},
		&core.TextField{Name: "container_id"},
		&core.TextField{Name: "name"},
		&core.TextField{Name: "image"},
		&core.TextField{Name: "status"},
		&core.TextField{Name: "compose_project"},
		&core.TextField{Name: "running_digest"},
		&core.TextField{Name: "update_digest"},
		&core.BoolField{Name: "update_available"},
		&core.DateField{Name: "last_update_check"},
	)
	require.NoError(t, app.Save(containers))

	policies := core.NewBaseCollection("update_policies")
	policies.Fields.Add(
		&core.TextField{Name: "container"},
		&core.BoolField{Name: "enabled"},
		&core.TextField{Name: "mode"},
	)
	require.NoError(t, app.Save(policies))

	history := core.NewBaseCollection("update_history")
	history.Fields.Add(
		&core.TextField{Name: "container"},
		&core.TextField{Name: "server"},
		&core.TextField{Name: "old_image"},
		&core.TextField{Name: "new_image"},
		&core.TextField{Name: "status"},
		&core.DateField{Name: "started_at"},
		&core.DateField{Name: "completed_at"},
		&core.TextField{Name: "error"},
	)
	require.NoError(t, app.Save(history))

	orch := NewUpdateOrchestrator(app, NewRegistryAdapter(""), channel.NewRegistry(app, nil), nil)
	return app, orch
}

func updateCollection(t *testing.T, app *tests.TestApp, name string) *core.Collection {
	t.Helper()

	col, err := app.FindCollectionByNameOrId(name)
	require.NoError(t, err)
	return col
}

type fakeDigestResolver struct {
	digests map[string]string
	errs    map[string]error
}

func (f *fakeDigestResolver) GetLatestDigest(_ context.Context, imageRef string) (string, error) {
	if err := f.errs[imageRef]; err != nil {
		return "", err
	}
	return f.digests[imageRef], nil
}

func TestCheckForUpdatesUsesRunningDigest(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	servers := updateCollection(t, app, "servers")

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	cases := []struct {
		image   string
		running string
		update  string
		remote  string
		want    bool
		known   bool
	}{
		{"repo:a", "sha256:old", "", "sha256:old", false, true},
		{"repo:b", "sha256:old", "sha256:new", "sha256:new", true, true},
		{"repo:c", "sha256:same", "sha256:same", "sha256:same", false, true},
		{"repo:d", "", "sha256:new", "sha256:new", false, false},
	}

	for _, c := range cases {
		rec := core.NewRecord(containers)
		rec.Set("server", server.Id)
		rec.Set("container_id", c.image)
		rec.Set("name", c.image)
		rec.Set("image", c.image)
		rec.Set("status", "running")
		rec.Set("running_digest", c.running)
		rec.Set("update_digest", c.update)
		require.NoError(t, app.Save(rec))
	}

	orch.digests = &fakeDigestResolver{digests: map[string]string{
		"repo:a": "sha256:old",
		"repo:b": "sha256:new",
		"repo:c": "sha256:same",
		"repo:d": "sha256:new",
	}}

	results, err := orch.CheckForUpdates(context.Background())
	require.NoError(t, err)
	require.Len(t, results, len(cases))

	byImage := make(map[string]CheckResult, len(results))
	for _, result := range results {
		byImage[result.Image] = result
	}

	for _, c := range cases {
		result, ok := byImage[c.image]
		require.True(t, ok)
		assert.Equal(t, c.want, result.UpdateAvail, c.image)
		assert.Equal(t, c.known, result.DigestKnown, c.image)
		assert.Equal(t, c.running, result.CurrentDigest, c.image)

		rec, err := app.FindRecordById("containers", result.ContainerID)
		require.NoError(t, err)
		assert.Equal(t, c.remote, rec.GetString("update_digest"), c.image)
		assert.Equal(t, c.want, rec.GetBool("update_available"), c.image)
	}
}

func TestCheckForUpdatesRegistryErrorKeepsState(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	servers := updateCollection(t, app, "servers")

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	past := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	rec := core.NewRecord(containers)
	rec.Set("server", server.Id)
	rec.Set("container_id", "c1")
	rec.Set("name", "app")
	rec.Set("image", "repo:err")
	rec.Set("status", "running")
	rec.Set("update_digest", "sha256:old")
	rec.Set("running_digest", "sha256:running")
	rec.Set("update_available", true)
	rec.Set("last_update_check", past)
	require.NoError(t, app.Save(rec))

	orch.digests = &fakeDigestResolver{errs: map[string]error{
		"repo:err": errors.New("registry down"),
	}}

	results, err := orch.CheckForUpdates(context.Background())
	require.NoError(t, err)
	require.Len(t, results, 1)
	assert.NotEmpty(t, results[0].Error)
	assert.True(t, results[0].DigestKnown)
	assert.Equal(t, "sha256:running", results[0].CurrentDigest)

	reloaded, err := app.FindRecordById("containers", rec.Id)
	require.NoError(t, err)
	assert.Equal(t, "sha256:old", reloaded.GetString("update_digest"))
	assert.True(t, reloaded.GetBool("update_available"))
	assert.True(t, reloaded.GetDateTime("last_update_check").Time().Equal(past))
}
