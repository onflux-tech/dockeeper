package services

import (
	"context"
	"errors"
	"io"
	"testing"
	"time"

	dockerregistry "github.com/docker/docker/api/types/registry"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/metadata"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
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

type hookDigestResolver struct {
	resolve func(imageRef string) (string, error)
}

func (f *hookDigestResolver) GetLatestDigest(_ context.Context, imageRef string) (string, error) {
	return f.resolve(imageRef)
}

type fakeUpdateStream struct {
	msgs []*agentpb.OpenDataStreamRequest
	pos  int
}

func (f *fakeUpdateStream) Send(*agentpb.OpenDataStreamResponse) error { return nil }

func (f *fakeUpdateStream) Recv() (*agentpb.OpenDataStreamRequest, error) {
	if f.pos >= len(f.msgs) {
		return nil, io.EOF
	}
	msg := f.msgs[f.pos]
	f.pos++
	return msg, nil
}

func (f *fakeUpdateStream) SetHeader(metadata.MD) error  { return nil }
func (f *fakeUpdateStream) SendHeader(metadata.MD) error { return nil }
func (f *fakeUpdateStream) SetTrailer(metadata.MD)       {}
func (f *fakeUpdateStream) Context() context.Context     { return context.Background() }
func (f *fakeUpdateStream) SendMsg(any) error            { return nil }
func (f *fakeUpdateStream) RecvMsg(any) error            { return nil }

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

func createUpdateContainer(t *testing.T, app *tests.TestApp, containers *core.Collection, serverID, name string, available bool, status, compose string) *core.Record {
	t.Helper()

	rec := core.NewRecord(containers)
	rec.Set("server", serverID)
	rec.Set("container_id", "docker-"+name)
	rec.Set("name", name)
	rec.Set("image", "repo:"+name)
	rec.Set("status", status)
	rec.Set("compose_project", compose)
	rec.Set("update_digest", "sha256:"+name)
	rec.Set("update_available", available)
	require.NoError(t, app.Save(rec))
	return rec
}

func addUpdatePolicy(t *testing.T, app *tests.TestApp, policies *core.Collection, containerID string) {
	t.Helper()

	policy := core.NewRecord(policies)
	policy.Set("container", containerID)
	policy.Set("enabled", true)
	policy.Set("mode", "auto")
	require.NoError(t, app.Save(policy))
}

func waitForHistoryCount(t *testing.T, app *tests.TestApp) []*core.Record {
	t.Helper()

	var rows []*core.Record
	lastCount := -1
	stable := 0
	require.Eventually(t, func() bool {
		var err error
		rows, err = app.FindRecordsByFilter("update_history", "", "", 0, 0)
		if err != nil {
			t.Errorf("find update history: %v", err)
			return false
		}

		if len(rows) == lastCount {
			stable++
		} else {
			stable = 0
			lastCount = len(rows)
		}
		return stable >= 4
	}, 2*time.Second, 50*time.Millisecond)
	return rows
}

func TestApplyPendingUpdatesUsesUpdateAvailable(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	servers := updateCollection(t, app, "servers")
	policies := updateCollection(t, app, "update_policies")

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	pending := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
	addUpdatePolicy(t, app, policies, pending.Id)
	upToDate := createUpdateContainer(t, app, containers, server.Id, "b", false, "running", "")
	addUpdatePolicy(t, app, policies, upToDate.Id)

	orch.ApplyPendingUpdates(context.Background())

	rows := waitForHistoryCount(t, app)
	require.Len(t, rows, 1)
	assert.Equal(t, pending.Id, rows[0].GetString("container"))
}

func TestPendingAutoUpdatesDeduplicates(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	servers := updateCollection(t, app, "servers")
	policies := updateCollection(t, app, "update_policies")

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	a := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
	b := createUpdateContainer(t, app, containers, server.Id, "b", false, "running", "")
	c := createUpdateContainer(t, app, containers, server.Id, "c", true, "exited", "")
	d := createUpdateContainer(t, app, containers, server.Id, "d", true, "running", "stack")

	addUpdatePolicy(t, app, policies, a.Id)
	addUpdatePolicy(t, app, policies, a.Id)
	addUpdatePolicy(t, app, policies, b.Id)
	addUpdatePolicy(t, app, policies, c.Id)
	addUpdatePolicy(t, app, policies, d.Id)

	pending, err := orch.pendingAutoUpdates()
	require.NoError(t, err)
	require.Len(t, pending, 1)
	assert.Equal(t, a.Id, pending[0].Id)
}

func TestMarkUpdateAppliedKeepsConcurrentChanges(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	servers := updateCollection(t, app, "servers")

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	rec := core.NewRecord(containers)
	rec.Set("server", server.Id)
	rec.Set("container_id", "old-id")
	rec.Set("name", "app")
	rec.Set("image", "repo:1")
	rec.Set("status", "running")
	rec.Set("update_available", true)
	require.NoError(t, app.Save(rec))

	rec.Set("container_id", "new-id")
	require.NoError(t, app.Save(rec))

	orch.markUpdateApplied(rec.Id)

	reloaded, err := app.FindRecordById("containers", rec.Id)
	require.NoError(t, err)
	assert.Equal(t, "new-id", reloaded.GetString("container_id"))
	assert.False(t, reloaded.GetBool("update_available"))

	require.NoError(t, app.Delete(reloaded))
	orch.markUpdateApplied(rec.Id)

	_, err = app.FindRecordById("containers", rec.Id)
	assert.Error(t, err)
}

func TestCountUnknownDigests(t *testing.T) {
	results := []CheckResult{
		{DigestKnown: true},
		{DigestKnown: false},
		{DigestKnown: true},
	}
	assert.Equal(t, 1, countUnknownDigests(results))
}

func TestExecuteUpdateSendsEncodedRegistryAuth(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	servers := updateCollection(t, app, "servers")

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	rec := core.NewRecord(containers)
	rec.Set("server", server.Id)
	rec.Set("container_id", "c1")
	rec.Set("name", "app")
	rec.Set("image", "user/repo")
	rec.Set("status", "running")
	require.NoError(t, app.Save(rec))

	orch.registryAdapter.SetCredentials(map[string]RegistryCredential{
		"registry-1.docker.io": {Username: "alice", Password: "secret"},
	})

	var captured *agentpb.OpenDataStreamSignal
	orch.openUpdateStream = func(_ context.Context, _ string, signal *agentpb.OpenDataStreamSignal) (<-chan agentpb.AgentDataStreamService_OpenDataStreamServer, error) {
		captured = signal
		ch := make(chan agentpb.AgentDataStreamService_OpenDataStreamServer, 1)
		ch <- &fakeUpdateStream{msgs: []*agentpb.OpenDataStreamRequest{
			{Payload: &agentpb.OpenDataStreamRequest_Complete{
				Complete: &agentpb.DataStreamComplete{Summary: "ok"},
			}},
		}}
		return ch, nil
	}

	require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id))
	require.NotNil(t, captured)

	cfg, err := dockerregistry.DecodeAuthConfig(captured.GetContainerUpdate().GetRegistryAuth())
	require.NoError(t, err)
	assert.Equal(t, "alice", cfg.Username)
	assert.Equal(t, "secret", cfg.Password)
}

func TestCheckForUpdatesKeepsConcurrentDiscoveryChanges(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	servers := updateCollection(t, app, "servers")

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	rec := core.NewRecord(containers)
	rec.Set("server", server.Id)
	rec.Set("container_id", "old-id")
	rec.Set("name", "app")
	rec.Set("image", "repo:concurrent")
	rec.Set("status", "running")
	rec.Set("running_digest", "sha256:old")
	require.NoError(t, app.Save(rec))

	orch.digests = &hookDigestResolver{resolve: func(string) (string, error) {
		current, err := app.FindRecordById("containers", rec.Id)
		if err != nil {
			t.Errorf("reload container: %v", err)
			return "", err
		}
		current.Set("container_id", "new-id")
		if err := app.Save(current); err != nil {
			t.Errorf("save container: %v", err)
			return "", err
		}
		return "sha256:remote", nil
	}}

	results, err := orch.CheckForUpdates(context.Background())
	require.NoError(t, err)
	require.Len(t, results, 1)
	assert.True(t, results[0].UpdateAvail)

	reloaded, err := app.FindRecordById("containers", rec.Id)
	require.NoError(t, err)
	assert.Equal(t, "new-id", reloaded.GetString("container_id"))
	assert.Equal(t, "sha256:remote", reloaded.GetString("update_digest"))
	assert.True(t, reloaded.GetBool("update_available"))
}

func TestExecuteUpdateClearsUpdateAvailableOnSuccess(t *testing.T) {
	cases := []struct {
		name    string
		message *agentpb.OpenDataStreamRequest
	}{
		{
			name: "done",
			message: &agentpb.OpenDataStreamRequest{
				Payload: &agentpb.OpenDataStreamRequest_Text{
					Text: &agentpb.DataStreamText{Line: "[done] updated"},
				},
			},
		},
		{
			name: "complete",
			message: &agentpb.OpenDataStreamRequest{
				Payload: &agentpb.OpenDataStreamRequest_Complete{
					Complete: &agentpb.DataStreamComplete{Summary: "ok"},
				},
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, orch := newUpdateTestApp(t)
			containers := updateCollection(t, app, "containers")
			servers := updateCollection(t, app, "servers")

			server := core.NewRecord(servers)
			server.Set("name", "host")
			server.Set("hostname", "host")
			server.Set("status", "online")
			require.NoError(t, app.Save(server))

			rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
			orch.openUpdateStream = func(context.Context, string, *agentpb.OpenDataStreamSignal) (<-chan agentpb.AgentDataStreamService_OpenDataStreamServer, error) {
				ch := make(chan agentpb.AgentDataStreamService_OpenDataStreamServer, 1)
				ch <- &fakeUpdateStream{msgs: []*agentpb.OpenDataStreamRequest{tc.message}}
				return ch, nil
			}

			require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id))

			reloaded, err := app.FindRecordById("containers", rec.Id)
			require.NoError(t, err)
			assert.False(t, reloaded.GetBool("update_available"))

			rows, err := app.FindRecordsByFilter("update_history", "container = {:id}", "", 0, 0, map[string]any{"id": rec.Id})
			require.NoError(t, err)
			require.Len(t, rows, 1)
			assert.Equal(t, "success", rows[0].GetString("status"))
		})
	}
}
