package grpc_handlers

import (
	"context"
	"io"
	"log/slog"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/agent/executor"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

type createRecordingExecutor struct {
	executor.Executor
	spec *executor.ContainerSpec
}

func (e *createRecordingExecutor) Create(_ context.Context, spec *executor.ContainerSpec) executor.Result {
	e.spec = spec
	return executor.Result{Success: true}
}

func TestCreateCommandSetsRegistryAuth(t *testing.T) {
	exec := &createRecordingExecutor{}
	handler := NewCommandsHandler(exec, slog.New(slog.NewTextHandler(io.Discard, nil)))

	resp, err := handler.ExecuteCommand(context.Background(), &agentpb.ExecuteCommandRequest{
		Type: agentpb.CommandType_COMMAND_TYPE_CREATE,
		Params: map[string]string{
			"spec":          `{"name":"app","image":"user/repo"}`,
			"registry_auth": "encoded-auth",
		},
	})

	require.NoError(t, err)
	require.True(t, resp.GetSuccess())
	require.NotNil(t, exec.spec)
	assert.Equal(t, "encoded-auth", exec.spec.RegistryAuth)
}
