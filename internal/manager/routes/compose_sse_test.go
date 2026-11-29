package routes

import (
	"testing"

	"github.com/stretchr/testify/require"

	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func TestComposeEventFromMessage(t *testing.T) {
	t.Run("error is done with exit code -1", func(t *testing.T) {
		ev := composeEventFromMessage(&agentpb.OpenDataStreamRequest{
			Payload: &agentpb.OpenDataStreamRequest_Error{
				Error: &agentpb.DataStreamError{Code: 500, Message: "write compose file: permission denied"},
			},
		})
		require.True(t, ev.Done)
		require.Equal(t, int32(-1), ev.ExitCode)
		require.Equal(t, "write compose file: permission denied", ev.Error)
	})

	t.Run("text maps line and stream", func(t *testing.T) {
		ev := composeEventFromMessage(&agentpb.OpenDataStreamRequest{
			Payload: &agentpb.OpenDataStreamRequest_Text{
				Text: &agentpb.DataStreamText{Line: "Creating", Stream: "stderr"},
			},
		})
		require.False(t, ev.Done)
		require.Equal(t, "Creating", ev.Line)
		require.Equal(t, "stderr", ev.Stream)
	})

	t.Run("complete maps exit code", func(t *testing.T) {
		ev := composeEventFromMessage(&agentpb.OpenDataStreamRequest{
			Payload: &agentpb.OpenDataStreamRequest_Complete{
				Complete: &agentpb.DataStreamComplete{ExitCode: 0},
			},
		})
		require.True(t, ev.Done)
		require.Equal(t, int32(0), ev.ExitCode)
	})
}
