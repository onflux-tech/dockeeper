package tunnel

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestDetectAgentRuntime(t *testing.T) {
	dir := t.TempDir()
	marker := filepath.Join(dir, "dockerenv")
	require.NoError(t, os.WriteFile(marker, nil, 0o644))
	cgroupV1 := filepath.Join(dir, "cgroup-v1")
	require.NoError(t, os.WriteFile(cgroupV1, []byte("0::/kubepods/burstable/pod1\n"), 0o644))
	cgroupV2 := filepath.Join(dir, "cgroup-v2")
	require.NoError(t, os.WriteFile(cgroupV2, []byte("0::/kubepods.slice/kubepods-burstable.slice/cri-containerd-abc.scope\n"), 0o644))

	require.Equal(t, AgentRuntimeDocker, detectAgentRuntimeFrom([]string{marker}, nil, containerCgroupMarkers))
	require.Equal(t, AgentRuntimeDocker, detectAgentRuntimeFrom(nil, []string{cgroupV1}, containerCgroupMarkers))
	require.Equal(t, AgentRuntimeDocker, detectAgentRuntimeFrom(nil, []string{cgroupV2}, containerCgroupMarkers))
	require.Equal(t, AgentRuntimeHost, detectAgentRuntimeFrom(nil, []string{filepath.Join(dir, "missing")}, containerCgroupMarkers))
}

func TestChannelInitCarriesVersionAndRuntime(t *testing.T) {
	c := &Client{serverID: "srv1", version: "v0.10.0", runtime: AgentRuntimeHost}

	init := c.channelInit()
	require.Equal(t, "srv1", init.GetServerId())
	require.Equal(t, "v0.10.0", init.GetAgentVersion())
	require.Equal(t, AgentRuntimeHost, init.GetRuntime())
}
