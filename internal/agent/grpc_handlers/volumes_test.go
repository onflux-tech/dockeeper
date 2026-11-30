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

type recordingVolumeExecutor struct {
	executor.Executor
	driverOpts map[string]string
}

func (r *recordingVolumeExecutor) CreateVolume(ctx context.Context, name, driver string, driverOpts, labels map[string]string) (string, error) {
	r.driverOpts = driverOpts
	return name, nil
}

func TestCreateVolumePassesDriverOptions(t *testing.T) {
	rec := &recordingVolumeExecutor{}
	handler := NewVolumeHandler(rec, slog.New(slog.NewTextHandler(io.Discard, nil)))

	resp, err := handler.CreateVolume(context.Background(), &agentpb.CreateVolumeRequest{
		Name:       "data",
		Driver:     "nfs",
		DriverOpts: map[string]string{"addr": "10.0.0.5", "path": "/exports/data"},
	})
	require.NoError(t, err)
	require.True(t, resp.GetSuccess())
	assert.Equal(t, map[string]string{"addr": "10.0.0.5", "path": "/exports/data"}, rec.driverOpts)
}
