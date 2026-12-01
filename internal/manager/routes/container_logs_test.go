package routes

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestBuildLogStreamSignalSince(t *testing.T) {
	sig := buildLogStreamSignal("cid-123", true, "500", "15m")
	req := sig.GetStreamLogs()
	require.NotNil(t, req)
	require.Equal(t, "cid-123", req.GetContainerId())
	require.True(t, req.GetFollow())
	require.Equal(t, uint32(500), req.GetTailLines())
	require.Equal(t, "15m", req.GetSince())

	sigEmpty := buildLogStreamSignal("cid-123", false, "invalid", "  ")
	reqEmpty := sigEmpty.GetStreamLogs()
	require.NotNil(t, reqEmpty)
	require.False(t, reqEmpty.GetFollow())
	require.Equal(t, uint32(100), reqEmpty.GetTailLines())
	require.Equal(t, "", reqEmpty.GetSince())
}
