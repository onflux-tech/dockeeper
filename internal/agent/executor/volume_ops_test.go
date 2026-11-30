package executor

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path"
	"strings"
	"sync"
	"testing"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/volume"
	dockerclient "github.com/docker/docker/client"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeVolumeDaemon struct {
	mu               sync.Mutex
	create           *volume.CreateOptions
	createCalls      int
	removeCalls      int
	containers       []container.Summary
	containersStatus int
	removeStatus     int
}

func newFakeVolumeDaemon(t *testing.T) (*fakeVolumeDaemon, *DockerExecutor) {
	t.Helper()

	daemon := &fakeVolumeDaemon{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/volumes/create"):
			var req volume.CreateOptions
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			daemon.mu.Lock()
			daemon.create = &req
			daemon.createCalls++
			daemon.mu.Unlock()
			writeFakeJSON(w, volume.Volume{Name: req.Name, Driver: req.Driver})
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/containers/json"):
			daemon.mu.Lock()
			status := daemon.containersStatus
			containers := daemon.containers
			daemon.mu.Unlock()
			if status != 0 {
				http.Error(w, "list containers failed", status)
				return
			}
			writeFakeJSON(w, containers)
		case r.Method == http.MethodDelete && strings.Contains(r.URL.Path, "/volumes/"):
			daemon.mu.Lock()
			status := daemon.removeStatus
			daemon.removeCalls++
			daemon.mu.Unlock()
			if status != 0 {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(status)
				_ = json.NewEncoder(w).Encode(map[string]string{"message": "remove " + path.Base(r.URL.Path) + ": volume is in use - [abc]"})
				return
			}
			w.WriteHeader(http.StatusNoContent)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)

	cli, err := dockerclient.NewClientWithOpts(
		dockerclient.WithHost(server.URL),
		dockerclient.WithVersion("1.47"),
	)
	require.NoError(t, err)
	t.Cleanup(func() { _ = cli.Close() })

	return daemon, NewDockerExecutorFromClient(cli)
}

func TestCreateVolumeMapsDriver(t *testing.T) {
	tests := []struct {
		name       string
		driver     string
		opts       map[string]string
		wantDriver string
		wantOpts   map[string]string
	}{
		{
			name:       "empty driver defaults to local",
			driver:     "",
			wantDriver: "local",
		},
		{
			name:       "local driver",
			driver:     "local",
			wantDriver: "local",
		},
		{
			name:       "nfs driver",
			driver:     "nfs",
			opts:       map[string]string{"addr": "10.0.0.5", "path": "/exports/data"},
			wantDriver: "local",
			wantOpts: map[string]string{
				"type":   "nfs",
				"o":      "addr=10.0.0.5,rw",
				"device": ":/exports/data",
			},
		},
		{
			name:       "nfs hostname",
			driver:     "nfs",
			opts:       map[string]string{"addr": "nfs.example.com", "path": "/data"},
			wantDriver: "local",
			wantOpts: map[string]string{
				"type":   "nfs",
				"o":      "addr=nfs.example.com,rw",
				"device": ":/data",
			},
		},
		{
			name:       "tmpfs driver",
			driver:     "tmpfs",
			opts:       map[string]string{"size": "64m"},
			wantDriver: "local",
			wantOpts: map[string]string{
				"type":   "tmpfs",
				"device": "tmpfs",
				"o":      "size=64m",
			},
		},
		{
			name:       "plugin driver passes through",
			driver:     "rexray/s3fs",
			wantDriver: "rexray/s3fs",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			daemon, exec := newFakeVolumeDaemon(t)

			got, err := exec.CreateVolume(context.Background(), "data", tc.driver, tc.opts, nil)
			require.NoError(t, err)
			assert.Equal(t, "data", got)

			daemon.mu.Lock()
			require.NotNil(t, daemon.create)
			create := *daemon.create
			daemon.mu.Unlock()

			assert.Equal(t, tc.wantDriver, create.Driver)
			assert.Equal(t, tc.wantOpts, create.DriverOpts)
		})
	}
}

func TestRemoveVolumeInUse(t *testing.T) {
	daemon, exec := newFakeVolumeDaemon(t)
	daemon.mu.Lock()
	daemon.containers = []container.Summary{
		{ID: "111111111111", Names: []string{"/db"}, Mounts: []container.MountPoint{{Type: "volume", Name: "data"}}},
		{ID: "222222222222", Names: []string{"/app"}, Mounts: []container.MountPoint{{Type: "volume", Name: "data"}}},
		{ID: "333333333333", Names: []string{"/other"}, Mounts: []container.MountPoint{{Type: "bind", Name: "data"}}},
	}
	daemon.mu.Unlock()

	err := exec.RemoveVolume(context.Background(), "data", false)
	require.ErrorContains(t, err, `volume "data" is in use`)
	assert.Contains(t, err.Error(), "app, db")

	daemon.mu.Lock()
	calls := daemon.removeCalls
	daemon.mu.Unlock()
	assert.Zero(t, calls)
}

func TestRemoveVolumeFree(t *testing.T) {
	daemon, exec := newFakeVolumeDaemon(t)

	require.NoError(t, exec.RemoveVolume(context.Background(), "data", true))

	daemon.mu.Lock()
	calls := daemon.removeCalls
	daemon.mu.Unlock()
	assert.Equal(t, 1, calls)
}

func TestRemoveVolumeConflictTranslated(t *testing.T) {
	daemon, exec := newFakeVolumeDaemon(t)
	daemon.mu.Lock()
	daemon.containersStatus = http.StatusInternalServerError
	daemon.removeStatus = http.StatusConflict
	daemon.mu.Unlock()

	err := exec.RemoveVolume(context.Background(), "data", false)
	require.ErrorContains(t, err, `volume "data" is in use`)
	assert.NotContains(t, err.Error(), "Error response from daemon")

	daemon.mu.Lock()
	calls := daemon.removeCalls
	daemon.mu.Unlock()
	assert.Equal(t, 1, calls)
}

func TestCreateVolumeRejectsInvalidOptions(t *testing.T) {
	tests := []struct {
		name    string
		driver  string
		opts    map[string]string
		wantErr string
	}{
		{name: "nfs without addr", driver: "nfs", opts: map[string]string{"path": "/data"}, wantErr: `requires option "addr"`},
		{name: "nfs without path", driver: "nfs", opts: map[string]string{"addr": "10.0.0.5"}, wantErr: `requires option "path"`},
		{name: "nfs unknown option", driver: "nfs", opts: map[string]string{"addr": "10.0.0.5", "path": "/data", "host": "x"}, wantErr: `unsupported option "host"`},
		{name: "nfs comma in addr", driver: "nfs", opts: map[string]string{"addr": "10.0.0.5,rw", "path": "/data"}, wantErr: `option "addr" is invalid`},
		{name: "nfs relative path", driver: "nfs", opts: map[string]string{"addr": "10.0.0.5", "path": "relative"}, wantErr: `option "path" is invalid`},
		{name: "tmpfs without size", driver: "tmpfs", wantErr: `requires option "size"`},
		{name: "tmpfs zero size", driver: "tmpfs", opts: map[string]string{"size": "0"}, wantErr: `option "size" is invalid`},
		{name: "tmpfs non numeric size", driver: "tmpfs", opts: map[string]string{"size": "abc"}, wantErr: `option "size" is invalid`},
		{name: "local with options", driver: "local", opts: map[string]string{"type": "nfs"}, wantErr: "does not accept driver options"},
		{name: "plugin with options", driver: "rexray/s3fs", opts: map[string]string{"opt": "1"}, wantErr: "does not accept driver options"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			daemon, exec := newFakeVolumeDaemon(t)

			_, err := exec.CreateVolume(context.Background(), "data", tc.driver, tc.opts, nil)
			require.ErrorContains(t, err, tc.wantErr)

			daemon.mu.Lock()
			calls := daemon.createCalls
			daemon.mu.Unlock()
			assert.Zero(t, calls)
		})
	}
}
