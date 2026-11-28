package executor

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/mount"
	dockerclient "github.com/docker/docker/client"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	recreateContainerID = "oldcontainer"
	recreatedID         = "newcontainer123456"
)

type fakeDockerDaemon struct {
	mu      sync.Mutex
	inspect container.InspectResponse
	calls   []string
	create  *container.CreateRequest
}

func newFakeDockerDaemon(t *testing.T, inspect container.InspectResponse) (*fakeDockerDaemon, *DockerExecutor) {
	t.Helper()

	daemon := &fakeDockerDaemon{inspect: inspect}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		daemon.mu.Lock()
		daemon.calls = append(daemon.calls, r.Method+" "+r.URL.Path)
		daemon.mu.Unlock()

		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/containers/"+recreateContainerID+"/json"):
			writeFakeJSON(w, daemon.inspect)
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/containers/"+recreateContainerID+"/stop"):
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodDelete && strings.HasSuffix(r.URL.Path, "/containers/"+recreateContainerID):
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/containers/create"):
			var req container.CreateRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			daemon.mu.Lock()
			daemon.create = &req
			daemon.mu.Unlock()
			writeFakeJSON(w, container.CreateResponse{ID: recreatedID})
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/start"):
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

func writeFakeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

func (d *fakeDockerDaemon) createdRequest(t *testing.T) *container.CreateRequest {
	t.Helper()

	d.mu.Lock()
	defer d.mu.Unlock()
	require.NotNil(t, d.create)
	return d.create
}

func (d *fakeDockerDaemon) called(method, path string) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	for _, call := range d.calls {
		if call == method+" "+path {
			return true
		}
	}
	return false
}

func (d *fakeDockerDaemon) anyDestructiveCall() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	for _, call := range d.calls {
		if strings.HasPrefix(call, http.MethodPost+" "+"/v1.47/containers/"+recreateContainerID+"/stop") ||
			strings.HasPrefix(call, http.MethodDelete+" "+"/v1.47/containers/"+recreateContainerID) ||
			strings.HasSuffix(call, "/containers/create") {
			return true
		}
	}
	return false
}

func runningInspect(mounts []container.MountPoint, hostConfig *container.HostConfig) container.InspectResponse {
	return container.InspectResponse{
		ContainerJSONBase: &container.ContainerJSONBase{
			ID:         recreateContainerID,
			Name:       "/web",
			State:      &container.State{Running: true},
			HostConfig: hostConfig,
		},
		Mounts: mounts,
		Config: &container.Config{
			Image:   "postgres:16",
			Env:     []string{"PGDATA=/old"},
			Volumes: map[string]struct{}{"/data": {}},
		},
	}
}

func TestRecreateWithEnvPreservesAnonymousVolume(t *testing.T) {
	daemon, exec := newFakeDockerDaemon(t, runningInspect(
		[]container.MountPoint{
			{
				Type:        mount.TypeVolume,
				Name:        "anon123",
				Source:      "/var/lib/docker/volumes/anon123/_data",
				Destination: "/data",
				RW:          true,
			},
		},
		&container.HostConfig{},
	))

	result := exec.RecreateWithEnv(context.Background(), recreateContainerID, []string{"PGDATA=/new"})

	require.Empty(t, result.Error)
	require.True(t, result.Success)

	req := daemon.createdRequest(t)
	assert.Equal(t, []string{"PGDATA=/new"}, req.Env)
	assert.Equal(t, []mount.Mount{
		{Type: mount.TypeVolume, Source: "anon123", Target: "/data"},
	}, req.HostConfig.Mounts)

	assert.True(t, daemon.called(http.MethodPost, "/v1.47/containers/"+recreateContainerID+"/stop"))
	assert.True(t, daemon.called(http.MethodDelete, "/v1.47/containers/"+recreateContainerID))
	assert.True(t, daemon.called(http.MethodPost, "/v1.47/containers/"+recreatedID+"/start"))
}

func TestRecreateWithEnvSkipsExplicitAndNonVolumeMounts(t *testing.T) {
	daemon, exec := newFakeDockerDaemon(t, runningInspect(
		[]container.MountPoint{
			{Type: mount.TypeVolume, Name: "anon123", Destination: "/data"},
			{Type: mount.TypeVolume, Destination: "/named"},
			{Type: mount.TypeVolume, Name: "covered", Destination: "/covered"},
			{Type: mount.TypeBind, Source: "/host/path", Destination: "/hostdata"},
			{Type: mount.TypeTmpfs, Destination: "/scratch"},
		},
		&container.HostConfig{
			Binds: []string{"named_data:/named/:rw"},
			Mounts: []mount.Mount{
				{Type: mount.TypeVolume, Source: "covered", Target: "/covered"},
			},
		},
	))

	result := exec.RecreateWithEnv(context.Background(), recreateContainerID, []string{"PGDATA=/new"})

	require.Empty(t, result.Error)
	require.True(t, result.Success)

	req := daemon.createdRequest(t)
	assert.Equal(t, []mount.Mount{
		{Type: mount.TypeVolume, Source: "covered", Target: "/covered"},
		{Type: mount.TypeVolume, Source: "anon123", Target: "/data"},
	}, req.HostConfig.Mounts)
}

func TestBindTarget(t *testing.T) {
	tests := []struct {
		bind string
		want string
	}{
		{"named:/data", "/data"},
		{"named:/data/", "/data"},
		{"named:/data:ro", "/data"},
		{"named:/data:rw", "/data"},
		{"/host/path:/data:ro", "/data"},
		{"/data", "/data"},
	}

	for _, tt := range tests {
		t.Run(tt.bind, func(t *testing.T) {
			assert.Equal(t, tt.want, bindTarget(tt.bind))
		})
	}
}

func TestRecreateWithEnvRejectsUnpreservableVolumeBeforeStopping(t *testing.T) {
	tests := []struct {
		name  string
		mount container.MountPoint
	}{
		{
			name:  "missing name",
			mount: container.MountPoint{Type: mount.TypeVolume, Destination: "/data"},
		},
		{
			name:  "missing destination",
			mount: container.MountPoint{Type: mount.TypeVolume, Name: "anon123"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			daemon, exec := newFakeDockerDaemon(t, runningInspect(
				[]container.MountPoint{tt.mount},
				&container.HostConfig{},
			))

			result := exec.RecreateWithEnv(context.Background(), recreateContainerID, []string{"PGDATA=/new"})

			assert.False(t, result.Success)
			assert.Contains(t, result.Error, "anonymous volume")
			assert.False(t, daemon.anyDestructiveCall())
		})
	}
}
