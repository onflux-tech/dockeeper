package grpc_handlers

import (
	"context"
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

type imagePullRecordingExecutor struct {
	executor.Executor
	imageRef string
	auth     string
}

func (e *imagePullRecordingExecutor) PullImageWithAuth(_ context.Context, imageRef, registryAuth string) (io.ReadCloser, error) {
	e.imageRef = imageRef
	e.auth = registryAuth
	return io.NopCloser(strings.NewReader("")), nil
}

func (e *imagePullRecordingExecutor) PullImageStream(context.Context, string) (io.ReadCloser, error) {
	return nil, io.EOF
}

type imagePullServerStream struct {
	sent []*agentpb.ImagePullProgress
}

func (s *imagePullServerStream) Send(progress *agentpb.ImagePullProgress) error {
	s.sent = append(s.sent, progress)
	return nil
}

func (s *imagePullServerStream) SetHeader(metadata.MD) error  { return nil }
func (s *imagePullServerStream) SendHeader(metadata.MD) error { return nil }
func (s *imagePullServerStream) SetTrailer(metadata.MD)       {}
func (s *imagePullServerStream) Context() context.Context     { return context.Background() }
func (s *imagePullServerStream) SendMsg(any) error            { return nil }
func (s *imagePullServerStream) RecvMsg(any) error            { return nil }

func TestImageHandlerPullImageUsesAuth(t *testing.T) {
	exec := &imagePullRecordingExecutor{}
	handler := NewImageHandler(exec, slog.New(slog.NewTextHandler(io.Discard, nil)))
	stream := &imagePullServerStream{}

	err := handler.PullImage(&agentpb.ImagePullRequest{
		ImageRef:     "user/repo",
		RegistryAuth: "encoded-auth",
	}, stream)

	require.NoError(t, err)
	assert.Equal(t, "user/repo", exec.imageRef)
	assert.Equal(t, "encoded-auth", exec.auth)
	require.NotEmpty(t, stream.sent)
	assert.True(t, stream.sent[len(stream.sent)-1].GetDone())
}
