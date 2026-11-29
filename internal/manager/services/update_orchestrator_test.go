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
		&core.JSONField{Name: "volumes"},
	)
	require.NoError(t, app.Save(containers))

	policies := core.NewBaseCollection("update_policies")
	policies.Fields.Add(
		&core.TextField{Name: "container"},
		&core.BoolField{Name: "enabled"},
		&core.TextField{Name: "mode"},
		&core.BoolField{Name: "backup_before_update"},
	)
	require.NoError(t, app.Save(policies))

	history := core.NewBaseCollection("update_history")
	history.Fields.Add(
		&core.TextField{Name: "container"},
		&core.TextField{Name: "server"},
		&core.TextField{Name: "old_image"},
		&core.TextField{Name: "new_image"},
		&core.TextField{Name: "old_digest"},
		&core.TextField{Name: "new_digest"},
		&core.TextField{Name: "origin"},
		&core.TextField{Name: "status"},
		&core.DateField{Name: "started_at"},
		&core.DateField{Name: "completed_at"},
		&core.TextField{Name: "error"},
	)
	require.NoError(t, app.Save(history))

	backupPolicies := core.NewBaseCollection("backup_policies")
	backupPolicies.Fields.Add(
		&core.TextField{Name: "server"},
		&core.TextField{Name: "volume"},
		&core.TextField{Name: "target_type"},
		&core.BoolField{Name: "enabled"},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	require.NoError(t, app.Save(backupPolicies))

	backupRecords := core.NewBaseCollection("backup_records")
	backupRecords.Fields.Add(
		&core.TextField{Name: "policy"},
		&core.TextField{Name: "status"},
		&core.TextField{Name: "error"},
		&core.DateField{Name: "started_at"},
		&core.DateField{Name: "completed_at"},
	)
	require.NoError(t, app.Save(backupRecords))

	orch := NewUpdateOrchestrator(app, NewRegistryAdapter(""), channel.NewRegistry(app, nil), nil, nil)
	orch.digests = &fakeDigestResolver{}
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

type backupCall struct {
	policyID string
	userID   string
	ip       string
}

type fakeBackupRunner struct {
	app       core.App
	status    string
	flipTo    string
	flipAfter time.Duration
	err       error
	cancel    context.CancelFunc
	order     *[]string
	calls     []backupCall
}

func (f *fakeBackupRunner) TriggerBackup(_ context.Context, policyID, userID, ip string) (string, error) {
	f.calls = append(f.calls, backupCall{policyID: policyID, userID: userID, ip: ip})
	if f.order != nil {
		*f.order = append(*f.order, "backup")
	}
	if f.err != nil {
		return "", f.err
	}
	if f.cancel != nil {
		f.cancel()
	}
	col, err := f.app.FindCachedCollectionByNameOrId("backup_records")
	if err != nil {
		return "", err
	}
	rec := core.NewRecord(col)
	rec.Set("policy", policyID)
	rec.Set("status", f.status)
	if f.status == "failed" {
		rec.Set("error", "disk full")
	}
	rec.Set("started_at", time.Now().UTC())
	if err := f.app.Save(rec); err != nil {
		return "", err
	}
	if f.flipTo != "" {
		recordID := rec.Id
		time.AfterFunc(f.flipAfter, func() {
			flipped, err := f.app.FindRecordById("backup_records", recordID)
			if err != nil {
				return
			}
			flipped.Set("status", f.flipTo)
			if f.flipTo == "failed" {
				flipped.Set("error", "disk full")
			}
			_ = f.app.Save(flipped)
		})
	}
	return rec.Id, nil
}

func addUpdatePolicyRecord(t *testing.T, app *tests.TestApp, policies *core.Collection, containerID, mode string, enabled, backup bool) *core.Record {
	t.Helper()

	policy := core.NewRecord(policies)
	policy.Set("container", containerID)
	policy.Set("enabled", enabled)
	policy.Set("mode", mode)
	policy.Set("backup_before_update", backup)
	require.NoError(t, app.Save(policy))
	return policy
}

func addBackupPolicy(t *testing.T, app *tests.TestApp, serverID, volume string) *core.Record {
	t.Helper()

	col, err := app.FindCollectionByNameOrId("backup_policies")
	require.NoError(t, err)
	policy := core.NewRecord(col)
	policy.Set("server", serverID)
	policy.Set("volume", volume)
	policy.Set("target_type", "volume")
	policy.Set("enabled", true)
	require.NoError(t, app.Save(policy))
	return policy
}

func setContainerVolumes(t *testing.T, app *tests.TestApp, rec *core.Record, mounts ...map[string]any) {
	t.Helper()

	rec.Set("volumes", mounts)
	require.NoError(t, app.Save(rec))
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
	assert.Equal(t, "auto", rows[0].GetString("origin"))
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

func addOnlineUpdateServer(t *testing.T, app *tests.TestApp) *core.Record {
	t.Helper()

	servers := updateCollection(t, app, "servers")
	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))
	return server
}

func completingUpdateStream(onOpen func()) updateStreamOpener {
	return func(context.Context, string, *agentpb.OpenDataStreamSignal) (<-chan agentpb.AgentDataStreamService_OpenDataStreamServer, error) {
		if onOpen != nil {
			onOpen()
		}
		ch := make(chan agentpb.AgentDataStreamService_OpenDataStreamServer, 1)
		ch <- &fakeUpdateStream{msgs: []*agentpb.OpenDataStreamRequest{
			{Payload: &agentpb.OpenDataStreamRequest_Complete{
				Complete: &agentpb.DataStreamComplete{Summary: "ok"},
			}},
		}}
		return ch, nil
	}
}

func TestExecuteUpdateRunsBackupBeforePull(t *testing.T) {
	cases := []struct {
		name    string
		trigger UpdateTrigger
		mode    string
	}{
		{
			name:    "manual",
			trigger: UpdateTrigger{Origin: UpdateOriginManual, UserID: "user-1", IP: "10.0.0.1"},
			mode:    "monitor",
		},
		{
			name:    "auto",
			trigger: UpdateTrigger{Origin: UpdateOriginAuto, UserID: "system", IP: "auto-update"},
			mode:    "auto",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, orch := newUpdateTestApp(t)
			containers := updateCollection(t, app, "containers")
			policies := updateCollection(t, app, "update_policies")

			server := addOnlineUpdateServer(t, app)
			rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
			setContainerVolumes(t, app, rec, map[string]any{"Type": "volume", "Name": "data"})
			addUpdatePolicyRecord(t, app, policies, rec.Id, tc.mode, true, true)
			backupPolicy := addBackupPolicy(t, app, server.Id, "data")

			var order []string
			runner := &fakeBackupRunner{app: app, status: "success", order: &order}
			orch.backups = runner
			orch.openUpdateStream = completingUpdateStream(func() {
				order = append(order, "stream")
			})

			require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, tc.trigger))

			assert.Equal(t, []string{"backup", "stream"}, order)
			require.Len(t, runner.calls, 1)
			assert.Equal(t, backupPolicy.Id, runner.calls[0].policyID)
			assert.Equal(t, tc.trigger.UserID, runner.calls[0].userID)
			assert.Equal(t, tc.trigger.IP, runner.calls[0].ip)
		})
	}
}

func TestExecuteUpdateAbortsWhenBackupFails(t *testing.T) {
	cases := []struct {
		name   string
		status string
		err    error
		cancel bool
	}{
		{name: "trigger error", err: errors.New("s3 down")},
		{name: "record failed", status: "failed"},
		{name: "wait canceled", status: "running", cancel: true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, orch := newUpdateTestApp(t)
			containers := updateCollection(t, app, "containers")
			policies := updateCollection(t, app, "update_policies")

			server := addOnlineUpdateServer(t, app)
			rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
			setContainerVolumes(t, app, rec, map[string]any{"Type": "volume", "Name": "data"})
			addUpdatePolicyRecord(t, app, policies, rec.Id, "auto", true, true)
			addBackupPolicy(t, app, server.Id, "data")

			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			runner := &fakeBackupRunner{app: app, status: tc.status, err: tc.err}
			if tc.cancel {
				runner.cancel = cancel
			}
			orch.backups = runner

			streamCalled := false
			orch.openUpdateStream = completingUpdateStream(func() {
				streamCalled = true
			})

			err := orch.ExecuteUpdate(ctx, rec.Id, UpdateTrigger{
				Origin: UpdateOriginAuto, UserID: "system", IP: "auto-update",
			})
			require.Error(t, err)
			assert.Contains(t, err.Error(), "backup before update")
			assert.False(t, streamCalled)

			reloaded, err := app.FindRecordById("containers", rec.Id)
			require.NoError(t, err)
			assert.Equal(t, "running", reloaded.GetString("status"))
			assert.Equal(t, "docker-a", reloaded.GetString("container_id"))

			rows, err := app.FindRecordsByFilter("update_history", "container = {:id}", "", 0, 0, map[string]any{"id": rec.Id})
			require.NoError(t, err)
			require.Len(t, rows, 1)
			assert.Equal(t, "failed", rows[0].GetString("status"))
			assert.Contains(t, rows[0].GetString("error"), "backup before update")
		})
	}
}

func TestExecuteUpdateSkipsBackupWithoutApplicablePolicy(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	policies := updateCollection(t, app, "update_policies")

	server := addOnlineUpdateServer(t, app)
	rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
	setContainerVolumes(t, app, rec, map[string]any{"Type": "volume", "Name": "data"})
	addUpdatePolicyRecord(t, app, policies, rec.Id, "auto", true, true)

	runner := &fakeBackupRunner{app: app, status: "success"}
	orch.backups = runner
	streamCalled := false
	orch.openUpdateStream = completingUpdateStream(func() {
		streamCalled = true
	})

	require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: UpdateOriginAuto}))
	assert.Empty(t, runner.calls)
	assert.True(t, streamCalled)
}

func TestExecuteUpdateSkipsBackupForEmptyOrInvalidVolumes(t *testing.T) {
	cases := []struct {
		name    string
		volumes any
		setup   func(t *testing.T, app *tests.TestApp, rec *core.Record)
	}{
		{name: "empty"},
		{
			name: "invalid",
			setup: func(t *testing.T, app *tests.TestApp, rec *core.Record) {
				rec.Set("volumes", "not-a-list")
				require.NoError(t, app.Save(rec))
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, orch := newUpdateTestApp(t)
			containers := updateCollection(t, app, "containers")
			policies := updateCollection(t, app, "update_policies")

			server := addOnlineUpdateServer(t, app)
			rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
			if tc.setup != nil {
				tc.setup(t, app, rec)
			}
			addUpdatePolicyRecord(t, app, policies, rec.Id, "auto", true, true)
			addBackupPolicy(t, app, server.Id, "data")

			runner := &fakeBackupRunner{app: app, status: "success"}
			orch.backups = runner
			orch.openUpdateStream = completingUpdateStream(nil)

			require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: UpdateOriginAuto}))
			assert.Empty(t, runner.calls)
		})
	}
}

func TestExecuteUpdateSkipsBackupWhenFlagDisabled(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")
	policies := updateCollection(t, app, "update_policies")

	server := addOnlineUpdateServer(t, app)
	rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
	setContainerVolumes(t, app, rec, map[string]any{"Type": "volume", "Name": "data"})
	addUpdatePolicyRecord(t, app, policies, rec.Id, "auto", true, false)
	addBackupPolicy(t, app, server.Id, "data")

	runner := &fakeBackupRunner{app: app, status: "success"}
	orch.backups = runner
	orch.openUpdateStream = completingUpdateStream(nil)

	require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: UpdateOriginAuto}))
	assert.Empty(t, runner.calls)
}

func TestExecuteUpdateSelectsPolicyByOrigin(t *testing.T) {
	cases := []struct {
		name           string
		origin         string
		monitorEnabled bool
		withAutoPolicy bool
		autoFlag       bool
		want           int
	}{
		{name: "auto ignores monitor flag", origin: UpdateOriginAuto, monitorEnabled: true, withAutoPolicy: true, autoFlag: false, want: 0},
		{name: "manual uses monitor flag", origin: UpdateOriginManual, monitorEnabled: true, withAutoPolicy: true, autoFlag: false, want: 1},
		{name: "manual ignores disabled monitor", origin: UpdateOriginManual, monitorEnabled: false, want: 0},
		{name: "auto any matching policy wins", origin: UpdateOriginAuto, monitorEnabled: false, withAutoPolicy: true, autoFlag: true, want: 1},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, orch := newUpdateTestApp(t)
			containers := updateCollection(t, app, "containers")
			policies := updateCollection(t, app, "update_policies")

			server := addOnlineUpdateServer(t, app)
			rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
			setContainerVolumes(t, app, rec, map[string]any{"Type": "volume", "Name": "data"})
			addUpdatePolicyRecord(t, app, policies, rec.Id, "monitor", tc.monitorEnabled, true)
			if tc.withAutoPolicy {
				addUpdatePolicyRecord(t, app, policies, rec.Id, "auto", true, tc.autoFlag)
			}
			addBackupPolicy(t, app, server.Id, "data")

			runner := &fakeBackupRunner{app: app, status: "success"}
			orch.backups = runner
			orch.openUpdateStream = completingUpdateStream(nil)

			require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: tc.origin}))
			assert.Len(t, runner.calls, tc.want)
		})
	}
}

func TestExecuteUpdateWaitsForBackupCompletion(t *testing.T) {
	cases := []struct {
		name       string
		flipTo     string
		wantStream bool
	}{
		{name: "success", flipTo: "success", wantStream: true},
		{name: "failed", flipTo: "failed", wantStream: false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, orch := newUpdateTestApp(t)
			containers := updateCollection(t, app, "containers")
			policies := updateCollection(t, app, "update_policies")

			server := addOnlineUpdateServer(t, app)
			rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
			setContainerVolumes(t, app, rec, map[string]any{"Type": "volume", "Name": "data"})
			addUpdatePolicyRecord(t, app, policies, rec.Id, "auto", true, true)
			addBackupPolicy(t, app, server.Id, "data")

			orch.backups = &fakeBackupRunner{
				app:       app,
				status:    "running",
				flipTo:    tc.flipTo,
				flipAfter: 15 * time.Millisecond,
			}
			orch.backupPollInterval = 5 * time.Millisecond

			streamCalled := false
			orch.openUpdateStream = func(context.Context, string, *agentpb.OpenDataStreamSignal) (<-chan agentpb.AgentDataStreamService_OpenDataStreamServer, error) {
				streamCalled = true
				rows, err := app.FindRecordsByFilter("backup_records", "", "", 1, 0)
				require.NoError(t, err)
				require.Len(t, rows, 1)
				assert.Equal(t, tc.flipTo, rows[0].GetString("status"))

				ch := make(chan agentpb.AgentDataStreamService_OpenDataStreamServer, 1)
				ch <- &fakeUpdateStream{msgs: []*agentpb.OpenDataStreamRequest{
					{Payload: &agentpb.OpenDataStreamRequest_Complete{
						Complete: &agentpb.DataStreamComplete{Summary: "ok"},
					}},
				}}
				return ch, nil
			}

			err := orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: UpdateOriginAuto})
			if tc.wantStream {
				require.NoError(t, err)
				assert.True(t, streamCalled)
				return
			}

			require.Error(t, err)
			assert.Contains(t, err.Error(), "backup before update")
			assert.False(t, streamCalled)
		})
	}
}

func TestUpdateSagaTimeoutFor(t *testing.T) {
	cases := []struct {
		origin string
		count  int
		want   time.Duration
	}{
		{origin: UpdateOriginManual, count: 0, want: 0},
		{origin: UpdateOriginManual, count: 2, want: updateSagaTimeout + 2*backupOperationTimeout},
		{origin: UpdateOriginAuto, count: 0, want: updateSagaTimeout},
		{origin: UpdateOriginAuto, count: 2, want: updateSagaTimeout + 2*backupOperationTimeout},
	}

	for _, tc := range cases {
		assert.Equal(t, tc.want, updateSagaTimeoutFor(tc.origin, tc.count), tc.origin)
	}
}

func TestExecuteUpdateRecordsDigestsAndOrigin(t *testing.T) {
	cases := []struct {
		name       string
		resolver   digestResolver
		wantDigest string
	}{
		{
			name:       "registry",
			resolver:   &fakeDigestResolver{digests: map[string]string{"repo:a": "sha256:pulled"}},
			wantDigest: "sha256:pulled",
		},
		{
			name:       "fallback",
			resolver:   &fakeDigestResolver{errs: map[string]error{"repo:a": errors.New("registry down")}},
			wantDigest: "sha256:target",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, orch := newUpdateTestApp(t)
			containers := updateCollection(t, app, "containers")

			server := addOnlineUpdateServer(t, app)
			rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
			rec.Set("running_digest", "sha256:running")
			rec.Set("update_digest", "sha256:target")
			require.NoError(t, app.Save(rec))

			orch.digests = tc.resolver
			orch.openUpdateStream = completingUpdateStream(nil)

			require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{
				Origin: UpdateOriginManual, UserID: "user-1", IP: "10.0.0.1",
			}))

			rows, err := app.FindRecordsByFilter("update_history", "container = {:id}", "", 0, 0, map[string]any{"id": rec.Id})
			require.NoError(t, err)
			require.Len(t, rows, 1)
			assert.Equal(t, "sha256:running", rows[0].GetString("old_digest"))
			assert.Equal(t, tc.wantDigest, rows[0].GetString("new_digest"))
			assert.Equal(t, "manual", rows[0].GetString("origin"))
			assert.Equal(t, "repo:a", rows[0].GetString("old_image"))
			assert.Equal(t, "repo:a", rows[0].GetString("new_image"))
		})
	}
}

func TestExecuteUpdateRollbackStoresOldDigest(t *testing.T) {
	app, orch := newUpdateTestApp(t)
	containers := updateCollection(t, app, "containers")

	server := addOnlineUpdateServer(t, app)
	rec := createUpdateContainer(t, app, containers, server.Id, "a", true, "running", "")
	rec.Set("running_digest", "sha256:running")
	require.NoError(t, app.Save(rec))

	orch.openUpdateStream = func(context.Context, string, *agentpb.OpenDataStreamSignal) (<-chan agentpb.AgentDataStreamService_OpenDataStreamServer, error) {
		ch := make(chan agentpb.AgentDataStreamService_OpenDataStreamServer, 1)
		ch <- &fakeUpdateStream{msgs: []*agentpb.OpenDataStreamRequest{
			{Payload: &agentpb.OpenDataStreamRequest_Text{
				Text: &agentpb.DataStreamText{Line: "[rolledback] back"},
			}},
		}}
		return ch, nil
	}

	err := orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: UpdateOriginManual})
	require.Error(t, err)

	rows, err := app.FindRecordsByFilter("update_history", "container = {:id}", "", 0, 0, map[string]any{"id": rec.Id})
	require.NoError(t, err)
	require.Len(t, rows, 1)
	assert.Equal(t, "rolledback", rows[0].GetString("status"))
	assert.Equal(t, "sha256:running", rows[0].GetString("new_digest"))
}

type ctxAwareDigestResolver struct {
	digest string
}

func (r *ctxAwareDigestResolver) GetLatestDigest(ctx context.Context, _ string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return r.digest, nil
}

func TestResolveUpdatedDigestIgnoresCanceledSaga(t *testing.T) {
	_, orch := newUpdateTestApp(t)
	orch.digests = &ctxAwareDigestResolver{digest: "sha256:pulled"}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	assert.Equal(t, "sha256:pulled", orch.resolveUpdatedDigest(ctx, "repo:a", "sha256:fallback"))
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

	require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: UpdateOriginManual}))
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

			require.NoError(t, orch.ExecuteUpdate(context.Background(), rec.Id, UpdateTrigger{Origin: UpdateOriginManual}))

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
