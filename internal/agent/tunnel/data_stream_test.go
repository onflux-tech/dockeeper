package tunnel

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/metadata"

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

type authRecordingExecutor struct {
	executor.Executor
	imageRef string
	auth     string
}

func (e *authRecordingExecutor) PullImageWithAuth(_ context.Context, imageRef, registryAuth string) (io.ReadCloser, error) {
	e.imageRef = imageRef
	e.auth = registryAuth
	return io.NopCloser(strings.NewReader("")), nil
}

func (e *authRecordingExecutor) PullImageStream(context.Context, string) (io.ReadCloser, error) {
	return nil, errors.New("unexpected PullImageStream call")
}

type recordingImagePullStream struct {
	sent []*agentpb.OpenDataStreamRequest
}

func (s *recordingImagePullStream) Send(req *agentpb.OpenDataStreamRequest) error {
	s.sent = append(s.sent, req)
	return nil
}

func (s *recordingImagePullStream) Recv() (*agentpb.OpenDataStreamResponse, error) {
	return nil, io.EOF
}

func (s *recordingImagePullStream) Header() (metadata.MD, error) { return nil, nil }
func (s *recordingImagePullStream) Trailer() metadata.MD         { return nil }
func (s *recordingImagePullStream) CloseSend() error             { return nil }
func (s *recordingImagePullStream) Context() context.Context     { return context.Background() }
func (s *recordingImagePullStream) SendMsg(any) error            { return nil }
func (s *recordingImagePullStream) RecvMsg(any) error            { return nil }

func TestStreamImagePullUsesAuth(t *testing.T) {
	exec := &authRecordingExecutor{}
	client := &Client{
		exec:   exec,
		logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	stream := &recordingImagePullStream{}

	err := client.streamImagePull(
		context.Background(),
		&agentpb.ImagePullRequest{ImageRef: "user/repo", RegistryAuth: "encoded-auth"},
		stream,
		"stream-1",
	)

	require.NoError(t, err)
	assert.Equal(t, "user/repo", exec.imageRef)
	assert.Equal(t, "encoded-auth", exec.auth)
	require.NotEmpty(t, stream.sent)
	assert.Equal(t, "stream-1", stream.sent[len(stream.sent)-1].GetStreamId())
	assert.NotNil(t, stream.sent[len(stream.sent)-1].GetComplete())
}
