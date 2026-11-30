package tunnel

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/agent/collector"
	"github.com/onflux-tech/dockeeper/internal/agent/executor"
)

func TestDetectAgentRuntime(t *testing.T) {
	dir := t.TempDir()
	marker := filepath.Join(dir, "dockerenv")
	require.NoError(t, os.WriteFile(marker, nil, 0o644))
	cgroupV1 := filepath.Join(dir, "cgroup-v1")
	require.NoError(t, os.WriteFile(cgroupV1, []byte("0::/kubepods/burstable/pod1\n"), 0o644))
	cgroupV2 := filepath.Join(dir, "cgroup-v2")
	require.NoError(t, os.WriteFile(cgroupV2, []byte("0::/kubepods.slice/kubepods-burstable.slice/cri-containerd-abc.scope\n"), 0o644))
	cgroupHost := filepath.Join(dir, "cgroup-host")
	require.NoError(t, os.WriteFile(cgroupHost, []byte("0::/system.slice/dockeeper-agent.service\n"), 0o644))

	require.Equal(t, AgentRuntimeDocker, detectAgentRuntimeFrom([]string{marker}, nil, containerCgroupMarkers))
	require.Equal(t, AgentRuntimeDocker, detectAgentRuntimeFrom(nil, []string{cgroupV1}, containerCgroupMarkers))
	require.Equal(t, AgentRuntimeDocker, detectAgentRuntimeFrom(nil, []string{cgroupV2}, containerCgroupMarkers))
	require.Equal(t, AgentRuntimeHost, detectAgentRuntimeFrom(nil, []string{cgroupHost}, containerCgroupMarkers))
	require.Equal(t, AgentRuntimeHost, detectAgentRuntimeFrom(nil, []string{filepath.Join(dir, "missing")}, containerCgroupMarkers))
}

func TestNewClientDetectsRuntime(t *testing.T) {
	dir := t.TempDir()
	marker := filepath.Join(dir, "dockerenv")
	require.NoError(t, os.WriteFile(marker, nil, 0o644))

	oldMarkers, oldPaths := containerMarkers, containerCgroupPaths
	t.Cleanup(func() {
		containerMarkers, containerCgroupPaths = oldMarkers, oldPaths
	})
	containerMarkers = []string{marker}
	containerCgroupPaths = nil

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	client := NewClient("srv1", "v0.10.0", nil, executor.NewNoopExecutor(), nil, collector.NewHostInventoryState(), logger, nil, t.TempDir())

	require.Equal(t, AgentRuntimeDocker, client.runtime)
	require.Equal(t, AgentRuntimeDocker, client.channelInit().GetRuntime())
	require.Empty(t, client.channelInit().GetOrchestrator())
}

func TestNewClientReportsOrchestrator(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	client := NewClient("srv1", "v0.10.0", nil, executor.NewNoopExecutor(), &collector.DockerClient{}, collector.NewHostInventoryState(), logger, nil, t.TempDir())

	require.Equal(t, "docker", client.channelInit().GetOrchestrator())
}

func TestChannelInitCarriesVersionAndRuntime(t *testing.T) {
	c := &Client{serverID: "srv1", version: "v0.10.0", runtime: AgentRuntimeHost}

	init := c.channelInit()
	require.Equal(t, "srv1", init.GetServerId())
	require.Equal(t, "v0.10.0", init.GetAgentVersion())
	require.Equal(t, AgentRuntimeHost, init.GetRuntime())
}
