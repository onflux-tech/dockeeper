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
	cgroup := filepath.Join(dir, "cgroup")
	require.NoError(t, os.WriteFile(cgroup, []byte("0::/kubepods/burstable/pod1\n"), 0o644))

	oldMarkers, oldPaths, oldCgroupMarkers := containerMarkers, containerCgroupPaths, containerCgroupMarkers
	t.Cleanup(func() {
		containerMarkers, containerCgroupPaths, containerCgroupMarkers = oldMarkers, oldPaths, oldCgroupMarkers
	})

	containerMarkers = []string{marker}
	containerCgroupPaths = nil
	require.Equal(t, AgentRuntimeDocker, detectAgentRuntime())

	containerMarkers = nil
	containerCgroupPaths = []string{cgroup}
	require.Equal(t, AgentRuntimeDocker, detectAgentRuntime())

	containerCgroupPaths = []string{filepath.Join(dir, "missing")}
	require.Equal(t, AgentRuntimeHost, detectAgentRuntime())
}

func TestChannelInitCarriesVersionAndRuntime(t *testing.T) {
	oldMarkers, oldPaths, oldCgroupMarkers := containerMarkers, containerCgroupPaths, containerCgroupMarkers
	t.Cleanup(func() {
		containerMarkers, containerCgroupPaths, containerCgroupMarkers = oldMarkers, oldPaths, oldCgroupMarkers
	})
	containerMarkers = []string{filepath.Join(t.TempDir(), "missing")}
	containerCgroupPaths = []string{filepath.Join(t.TempDir(), "missing")}

	c := &Client{serverID: "srv1", version: "v0.10.0"}
	init := c.channelInit()
	require.Equal(t, "srv1", init.GetServerId())
	require.Equal(t, "v0.10.0", init.GetAgentVersion())
	require.Equal(t, AgentRuntimeHost, init.GetRuntime())
}
