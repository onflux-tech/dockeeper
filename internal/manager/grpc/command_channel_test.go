package grpc

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/require"

	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func TestApplyChannelInitRecordsAgentInfo(t *testing.T) {
	app, col := newEnrollmentTestApp(t)
	server := core.NewRecord(col)
	server.Set("name", "host")
	server.Set("agent_version", "v0.9.0")
	server.Set("agent_runtime", "host")
	require.NoError(t, app.Save(server))

	applyChannelInit(app, server.Id, &agentpb.ChannelInit{AgentVersion: "v0.10.0", Runtime: "docker"})
	reloaded, err := app.FindRecordById("servers", server.Id)
	require.NoError(t, err)
	require.Equal(t, "v0.10.0", reloaded.GetString("agent_version"))
	require.Equal(t, "docker", reloaded.GetString("agent_runtime"))

	applyChannelInit(app, server.Id, &agentpb.ChannelInit{})
	reloaded, err = app.FindRecordById("servers", server.Id)
	require.NoError(t, err)
	require.Equal(t, "v0.10.0", reloaded.GetString("agent_version"))
	require.Empty(t, reloaded.GetString("agent_runtime"))
}
