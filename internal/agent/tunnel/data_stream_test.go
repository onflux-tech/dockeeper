package tunnel

import (
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/agent/executor"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

type recordingComposeStream struct {
	sent []*agentpb.OpenDataStreamRequest
}

func (r *recordingComposeStream) Send(req *agentpb.OpenDataStreamRequest) error {
	r.sent = append(r.sent, req)
	return nil
}

func TestSendComposeResultReportsError(t *testing.T) {
	stream := &recordingComposeStream{}

	err := sendComposeResult(stream, "stream-1", "up", executor.ComposeResult{
		ExitCode: -1,
		Error:    "write compose file: permission denied",
	})
	require.NoError(t, err)
	require.Len(t, stream.sent, 1)
	require.Equal(t, "stream-1", stream.sent[0].GetStreamId())
	require.Equal(t, "write compose file: permission denied", stream.sent[0].GetError().GetMessage())
}

func TestSendComposeResultSendsComplete(t *testing.T) {
	stream := &recordingComposeStream{}

	err := sendComposeResult(stream, "stream-1", "up", executor.ComposeResult{ExitCode: 0})
	require.NoError(t, err)
	require.Len(t, stream.sent, 1)
	require.Equal(t, int32(0), stream.sent[0].GetComplete().GetExitCode())
	require.Equal(t, "compose up finished", stream.sent[0].GetComplete().GetSummary())
}
