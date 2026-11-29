package collector

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/docker/docker/api/types"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/volume"
	dockerclient "github.com/docker/docker/client"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

type fakeVolumeUsageDaemon struct {
	mu          sync.Mutex
	volumes     []*volume.Volume
	usage       []*volume.Volume
	usageStatus int
	usageHang   bool
	containers  []container.Summary
	dfCalls     int
}

func newFakeVolumeUsageDaemon(t *testing.T) (*fakeVolumeUsageDaemon, *DockerClient) {
	t.Helper()

	daemon := &fakeVolumeUsageDaemon{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/volumes"):
			daemon.mu.Lock()
			volumes := daemon.volumes
			daemon.mu.Unlock()
			writeVolumeJSON(w, volume.ListResponse{Volumes: volumes})
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/containers/json"):
			daemon.mu.Lock()
			containers := daemon.containers
			daemon.mu.Unlock()
			writeVolumeJSON(w, containers)
		case r.Method == http.MethodGet && strings.HasSuffix(r.URL.Path, "/system/df"):
			daemon.mu.Lock()
			daemon.dfCalls++
			status := daemon.usageStatus
			usage := daemon.usage
			hang := daemon.usageHang
			daemon.mu.Unlock()

			if hang {
				<-r.Context().Done()
				return
			}
			if status != 0 {
				http.Error(w, "disk usage failed", status)
				return
			}
			writeVolumeJSON(w, types.DiskUsage{Volumes: usage})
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

	return daemon, &DockerClient{cli: cli, lastCPU: make(map[string]container.CPUStats)}
}

func writeVolumeJSON(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

func volumesBySize(volumes []*agentpb.VolumeInfo) map[string]uint64 {
	sizes := make(map[string]uint64, len(volumes))
	for _, v := range volumes {
		sizes[v.GetName()] = v.GetSize()
	}
	return sizes
}

func TestListVolumesReportsDiskUsage(t *testing.T) {
	daemon, client := newFakeVolumeUsageDaemon(t)
	daemon.mu.Lock()
	daemon.volumes = []*volume.Volume{
		{Name: "data", Driver: "local"},
		{Name: "cache", Driver: "local"},
	}
	daemon.usage = []*volume.Volume{
		{Name: "data", UsageData: &volume.UsageData{Size: 2048}},
		{Name: "cache", UsageData: &volume.UsageData{Size: 1024}},
	}
	daemon.mu.Unlock()

	got, err := client.ListVolumes(context.Background())
	require.NoError(t, err)

	sizes := volumesBySize(got)
	assert.Equal(t, uint64(2048), sizes["data"])
	assert.Equal(t, uint64(1024), sizes["cache"])
}

func TestListVolumesWithoutUsageData(t *testing.T) {
	daemon, client := newFakeVolumeUsageDaemon(t)
	daemon.mu.Lock()
	daemon.volumes = []*volume.Volume{
		{Name: "data", Driver: "local"},
		{Name: "cache", Driver: "local"},
		{Name: "nfsvol", Driver: "local"},
	}
	daemon.usage = []*volume.Volume{
		{Name: "data", UsageData: &volume.UsageData{Size: 512}},
		{Name: "nfsvol", UsageData: &volume.UsageData{Size: -1}},
		{Name: "absent", UsageData: &volume.UsageData{Size: 999}},
	}
	daemon.mu.Unlock()

	got, err := client.ListVolumes(context.Background())
	require.NoError(t, err)

	sizes := volumesBySize(got)
	assert.Equal(t, uint64(512), sizes["data"])
	assert.Equal(t, uint64(0), sizes["cache"])
	assert.Equal(t, uint64(0), sizes["nfsvol"])
	assert.NotContains(t, sizes, "absent")
}

func TestListVolumesSurvivesDiskUsageFailure(t *testing.T) {
	daemon, client := newFakeVolumeUsageDaemon(t)
	daemon.mu.Lock()
	daemon.volumes = []*volume.Volume{{Name: "data", Driver: "local"}}
	daemon.usageStatus = http.StatusInternalServerError
	daemon.mu.Unlock()

	got, err := client.ListVolumes(context.Background())
	require.NoError(t, err)
	require.Len(t, got, 1)
	assert.Zero(t, got[0].GetSize())

	_, err = client.ListVolumes(context.Background())
	require.NoError(t, err)

	daemon.mu.Lock()
	dfCalls := daemon.dfCalls
	daemon.mu.Unlock()
	assert.Equal(t, 1, dfCalls)
}

func TestListVolumesCachesDiskUsage(t *testing.T) {
	daemon, client := newFakeVolumeUsageDaemon(t)
	daemon.mu.Lock()
	daemon.volumes = []*volume.Volume{{Name: "data", Driver: "local"}}
	daemon.usage = []*volume.Volume{{Name: "data", UsageData: &volume.UsageData{Size: 2048}}}
	daemon.mu.Unlock()

	first, err := client.ListVolumes(context.Background())
	require.NoError(t, err)
	require.Len(t, first, 1)
	assert.Equal(t, uint64(2048), first[0].GetSize())

	daemon.mu.Lock()
	daemon.usage = []*volume.Volume{{Name: "data", UsageData: &volume.UsageData{Size: 4096}}}
	daemon.mu.Unlock()

	second, err := client.ListVolumes(context.Background())
	require.NoError(t, err)
	require.Len(t, second, 1)
	assert.Equal(t, uint64(2048), second[0].GetSize())

	daemon.mu.Lock()
	dfCalls := daemon.dfCalls
	daemon.mu.Unlock()
	assert.Equal(t, 1, dfCalls)
}

func TestListVolumesKeepsLastSizeOnDiskUsageFailure(t *testing.T) {
	daemon, client := newFakeVolumeUsageDaemon(t)
	daemon.mu.Lock()
	daemon.volumes = []*volume.Volume{{Name: "data", Driver: "local"}}
	daemon.usage = []*volume.Volume{{Name: "data", UsageData: &volume.UsageData{Size: 2048}}}
	daemon.mu.Unlock()

	first, err := client.ListVolumes(context.Background())
	require.NoError(t, err)
	require.Len(t, first, 1)
	require.Equal(t, uint64(2048), first[0].GetSize())

	client.volumeUsageMu.Lock()
	client.volumeUsageAt = time.Now().Add(-time.Hour)
	client.volumeUsageMu.Unlock()

	daemon.mu.Lock()
	daemon.usageStatus = http.StatusInternalServerError
	daemon.mu.Unlock()

	second, err := client.ListVolumes(context.Background())
	require.NoError(t, err)
	require.Len(t, second, 1)
	assert.Equal(t, uint64(2048), second[0].GetSize())

	daemon.mu.Lock()
	dfCalls := daemon.dfCalls
	daemon.mu.Unlock()
	assert.Equal(t, 2, dfCalls)
}

func TestListVolumesDiskUsageTimeout(t *testing.T) {
	daemon, client := newFakeVolumeUsageDaemon(t)
	daemon.mu.Lock()
	daemon.volumes = []*volume.Volume{{Name: "data", Driver: "local"}}
	daemon.usageHang = true
	daemon.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	start := time.Now()
	got, err := client.ListVolumes(ctx)
	require.NoError(t, err)
	require.Less(t, time.Since(start), 3*time.Second)
	require.Len(t, got, 1)
	assert.Zero(t, got[0].GetSize())
}
