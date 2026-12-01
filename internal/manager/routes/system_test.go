package routes

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/services"
	_ "github.com/onflux-tech/dockeeper/migrations"
)

type fakeAgentUpdateService struct {
	current    string
	release    *services.Release
	releaseErr error
	hasAsset   bool
	assetData  []byte
	assetErr   error
	updateErr  error
	updatedTo  string
	updateCtx  context.Context
	onUpdate   func(context.Context) error
}

func (f *fakeAgentUpdateService) CurrentVersion() string { return f.current }

func (f *fakeAgentUpdateService) CheckForUpdate() (*services.Release, bool, error) {
	return f.release, false, f.releaseErr
}

func (f *fakeAgentUpdateService) HasAsset(*services.Release, string, string) bool {
	return f.hasAsset
}

func (f *fakeAgentUpdateService) FindAgentAsset(release *services.Release, goos, goarch string) *services.ReleaseAsset {
	if release == nil {
		return nil
	}
	suffix := "_" + goos + "_" + goarch
	for _, asset := range release.Assets {
		if strings.HasPrefix(asset.Name, "dockeeper-agent_") && strings.Contains(asset.Name, suffix) {
			a := asset
			return &a
		}
	}
	return nil
}

func (f *fakeAgentUpdateService) DownloadAsset(*services.Release, string, string, string) ([]byte, string, error) {
	return f.assetData, "checksum", f.assetErr
}

func (f *fakeAgentUpdateService) UpdateAgent(ctx context.Context, _, version string, _ []byte, _ string) error {
	f.updateCtx = ctx
	f.updatedTo = version
	if f.onUpdate != nil {
		return f.onUpdate(ctx)
	}
	return f.updateErr
}

func newSystemTestApp(t *testing.T) *tests.TestApp {
	t.Helper()
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)
	return app
}

func systemTestServer(t *testing.T, app *tests.TestApp, agentVersion, runtime string) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	server := core.NewRecord(col)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	server.Set("ip_address", "127.0.0.1")
	server.Set("os", "linux")
	server.Set("arch", "amd64")
	server.Set("agent_version", agentVersion)
	server.Set("agent_runtime", runtime)
	require.NoError(t, app.Save(server))
	return server
}

func useBundledAgentBinary(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "dockeeper-agent-linux-amd64"), make([]byte, 2048), 0o644))
	old := agentBinaryDirs
	agentBinaryDirs = []string{dir}
	t.Cleanup(func() { agentBinaryDirs = old })
}

func useNoBundledAgentBinary(t *testing.T) {
	t.Helper()
	old := agentBinaryDirs
	agentBinaryDirs = []string{t.TempDir()}
	t.Cleanup(func() { agentBinaryDirs = old })
}

func doAgentRequest(t *testing.T, app core.App, handler func(e *core.RequestEvent) error, method, serverID string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, "/api/dk/system/update/agent/"+serverID, nil)
	req.SetPathValue("id", serverID)
	rec := httptest.NewRecorder()
	e := &core.RequestEvent{App: app}
	e.Request = req
	e.Response = rec
	require.NoError(t, handler(e))
	return rec
}

func sseEvent(t *testing.T, body, step string) (string, map[string]any) {
	t.Helper()
	for _, block := range strings.Split(body, "\n\n") {
		lines := strings.Split(block, "\n")
		if len(lines) < 2 || !strings.HasPrefix(lines[0], "event: ") {
			continue
		}
		var data map[string]any
		if err := json.Unmarshal([]byte(strings.TrimPrefix(lines[1], "data: ")), &data); err != nil {
			continue
		}
		if data["step"] == step {
			return strings.TrimPrefix(lines[0], "event: "), data
		}
	}
	t.Fatalf("event with step %q not found in body:\n%s", step, body)
	return "", nil
}

func sseNamedEvent(t *testing.T, body, name string) map[string]any {
	t.Helper()
	for _, block := range strings.Split(body, "\n\n") {
		lines := strings.Split(block, "\n")
		if len(lines) < 2 || lines[0] != "event: "+name {
			continue
		}
		var data map[string]any
		require.NoError(t, json.Unmarshal([]byte(strings.TrimPrefix(lines[1], "data: ")), &data))
		return data
	}
	t.Fatalf("event %q not found in body:\n%s", name, body)
	return nil
}

func TestAgentUpdatePlanRoute(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "docker")
	svc := &fakeAgentUpdateService{
		current:  "v0.9.0",
		release:  &services.Release{TagName: "v0.10.0"},
		hasAsset: true,
	}

	rec := doAgentRequest(t, app, handleAgentUpdatePlan(app, svc), http.MethodGet, server.Id)

	require.Equal(t, http.StatusOK, rec.Code)
	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, "release", body["source"])
	require.Equal(t, "v0.9.0", body["from_version"])
	require.Equal(t, "v0.10.0", body["to_version"])
	require.Equal(t, true, body["available"])
	require.Equal(t, "docker", body["agent_runtime"])
}

func TestAgentUpdatePlanRouteBundled(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "host")
	svc := &fakeAgentUpdateService{
		current:  "v0.10.0",
		release:  &services.Release{TagName: "v0.9.0"},
		hasAsset: true,
	}

	rec := doAgentRequest(t, app, handleAgentUpdatePlan(app, svc), http.MethodGet, server.Id)

	require.Equal(t, http.StatusOK, rec.Code)
	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, "bundled", body["source"])
	require.Equal(t, "v0.10.0", body["to_version"])
	require.Equal(t, true, body["available"])
	require.Equal(t, "host", body["agent_runtime"])
}

func TestAgentUpdatePostAlreadyUpToDate(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.10.0", "host")
	svc := &fakeAgentUpdateService{
		current:  "v0.10.0",
		release:  &services.Release{TagName: "v0.10.0"},
		hasAsset: true,
	}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, "application/json", rec.Header().Get("Content-Type"))
	var body map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, false, body["available"])
	require.Equal(t, "agent already up to date", body["message"])
}

func TestAgentUpdatePostReportsBundled(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.8.0", "host")
	svc := &fakeAgentUpdateService{
		current:  "v0.9.0",
		release:  &services.Release{TagName: "v0.9.0"},
		hasAsset: true,
	}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	event, data := sseEvent(t, rec.Body.String(), "resolved")
	require.Equal(t, "progress", event)
	require.Equal(t, "bundled", data["source"])
	require.Equal(t, "v0.9.0", data["to_version"])

	event, _ = sseEvent(t, rec.Body.String(), "downloading")
	require.Equal(t, "progress", event)
	event, _ = sseEvent(t, rec.Body.String(), "uploading")
	require.Equal(t, "progress", event)

	event, data = sseEvent(t, rec.Body.String(), "done")
	require.Equal(t, "complete", event)
	require.Equal(t, "v0.9.0", data["version"])
	require.Equal(t, "bundled", data["source"])
	require.Equal(t, "v0.8.0", data["from_version"])
	require.Equal(t, "v0.9.0", data["to_version"])
	require.Equal(t, "v0.9.0", svc.updatedTo)
}

func TestAgentUpdatePostReportsRelease(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "docker")
	svc := &fakeAgentUpdateService{
		current:   "v0.9.0",
		release:   &services.Release{TagName: "v0.10.0"},
		hasAsset:  true,
		assetData: make([]byte, 2048),
	}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	event, data := sseEvent(t, rec.Body.String(), "resolved")
	require.Equal(t, "progress", event)
	require.Equal(t, "release", data["source"])
	require.Equal(t, "v0.10.0", data["to_version"])

	event, data = sseEvent(t, rec.Body.String(), "done")
	require.Equal(t, "complete", event)
	require.Equal(t, "v0.10.0", data["version"])
	require.Equal(t, "release", data["source"])
	require.Equal(t, "v0.9.0", data["from_version"])
	require.Equal(t, "v0.10.0", data["to_version"])
	require.Equal(t, "v0.10.0", svc.updatedTo)
}

func TestAgentUpdatePostFallsBackToBundled(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "host")
	svc := &fakeAgentUpdateService{
		current:  "v0.10.0",
		release:  &services.Release{TagName: "v0.11.0"},
		hasAsset: true,
		assetErr: errors.New("download failed"),
	}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	event, data := sseEvent(t, rec.Body.String(), "fallback")
	require.Equal(t, "progress", event)
	require.Equal(t, "bundled", data["source"])
	require.Equal(t, "v0.10.0", data["to_version"])

	event, data = sseEvent(t, rec.Body.String(), "done")
	require.Equal(t, "complete", event)
	require.Equal(t, "v0.10.0", data["version"])
	require.Equal(t, "bundled", data["source"])
	require.Equal(t, "v0.9.0", data["from_version"])
	require.Equal(t, "v0.10.0", data["to_version"])
	require.Equal(t, "v0.10.0", svc.updatedTo)
}

func TestAgentUpdatePostReportsAssetSize(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "docker")
	svc := &fakeAgentUpdateService{
		current: "v0.9.0",
		release: &services.Release{
			TagName: "v0.10.0",
			Assets: []services.ReleaseAsset{
				{Name: "dockeeper-agent_0.10.0_linux_amd64.tar.gz", Size: 25798208},
			},
		},
		hasAsset:  true,
		assetData: make([]byte, 2048),
	}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	_, data := sseEvent(t, rec.Body.String(), "downloading")
	require.Equal(t, float64(25798208), data["bytes"])

	_, data = sseEvent(t, rec.Body.String(), "uploading")
	require.Equal(t, float64(65536), data["chunk_bytes"])
}

func TestAgentUpdatePostReportsBundledAssetSize(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.8.0", "host")
	svc := &fakeAgentUpdateService{
		current:  "v0.9.0",
		release:  &services.Release{TagName: "v0.9.0"},
		hasAsset: true,
	}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	_, data := sseEvent(t, rec.Body.String(), "downloading")
	require.Equal(t, float64(2048), data["bytes"])

	_, data = sseEvent(t, rec.Body.String(), "uploading")
	require.Equal(t, float64(65536), data["chunk_bytes"])
}

func TestAgentUpdatePostReportsDownloadErrorWithoutBundled(t *testing.T) {
	app := newSystemTestApp(t)
	useNoBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "host")
	svc := &fakeAgentUpdateService{
		current:  "v0.10.0",
		release:  &services.Release{TagName: "v0.11.0"},
		hasAsset: true,
		assetErr: errors.New("download failed"),
	}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	data := sseNamedEvent(t, rec.Body.String(), "error")
	require.Equal(t, "download failed", data["message"])
}

func TestAgentUpdatePlanRouteNoBinary(t *testing.T) {
	app := newSystemTestApp(t)
	useNoBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "host")
	svc := &fakeAgentUpdateService{current: "v0.9.0"}

	rec := doAgentRequest(t, app, handleAgentUpdatePlan(app, svc), http.MethodGet, server.Id)

	require.Equal(t, http.StatusBadGateway, rec.Code)
	var body map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, "no agent binary available for linux/amd64", body["error"])
}

func TestAgentUpdatePlanRouteReleaseErrorNoBinary(t *testing.T) {
	app := newSystemTestApp(t)
	useNoBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "host")
	svc := &fakeAgentUpdateService{
		current:    "v0.9.0",
		releaseErr: errors.New("github down"),
	}

	rec := doAgentRequest(t, app, handleAgentUpdatePlan(app, svc), http.MethodGet, server.Id)

	require.Equal(t, http.StatusBadGateway, rec.Code)
	var body map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, "no agent binary available for linux/amd64", body["error"])
}

func TestAgentUpdatePostNoBinary(t *testing.T) {
	app := newSystemTestApp(t)
	useNoBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "host")
	svc := &fakeAgentUpdateService{current: "v0.9.0"}

	rec := doAgentRequest(t, app, handleAgentUpdate(app, svc), http.MethodPost, server.Id)

	require.Equal(t, http.StatusBadGateway, rec.Code)
	var body map[string]string
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
	require.Equal(t, "no agent binary available for linux/amd64", body["error"])
}

func TestAgentUpdatePostDerivesRequestContext(t *testing.T) {
	app := newSystemTestApp(t)
	useBundledAgentBinary(t)
	server := systemTestServer(t, app, "v0.9.0", "docker")

	reqCtx, cancel := context.WithCancel(context.Background())
	var ctxErrDuringCancel error
	svc := &fakeAgentUpdateService{
		current:  "v0.9.0",
		release:  &services.Release{TagName: "v0.10.0"},
		hasAsset: true,
		onUpdate: func(ctx context.Context) error {
			cancel()
			ctxErrDuringCancel = ctx.Err()
			return ctxErrDuringCancel
		},
	}

	req := httptest.NewRequest(http.MethodPost, "/api/dk/system/update/agent/"+server.Id, nil).WithContext(reqCtx)
	req.SetPathValue("id", server.Id)
	rec := httptest.NewRecorder()
	e := &core.RequestEvent{App: app}
	e.Request = req
	e.Response = rec

	err := handleAgentUpdate(app, svc)(e)
	require.NoError(t, err)
	require.ErrorIs(t, ctxErrDuringCancel, context.Canceled)
	require.ErrorIs(t, svc.updateCtx.Err(), context.Canceled)
}
