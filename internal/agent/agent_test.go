package agent

import (
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func TestBackoffBase(t *testing.T) {
	d := backoff(1)
	assert.GreaterOrEqual(t, d, 750*time.Millisecond, "first attempt should be ~1s ±25%%")
	assert.LessOrEqual(t, d, 1250*time.Millisecond)
}

func TestBackoffGrows(t *testing.T) {
	d1 := backoff(1)
	d5 := backoff(5)
	assert.Greater(t, d5, d1, "backoff should grow with attempts")
}

func TestBackoffMaxCap(t *testing.T) {
	d := backoff(100)
	// With 25% jitter, max should be at most backoffMax * 1.25
	ceiling := time.Duration(float64(backoffMax) * 1.25)
	assert.LessOrEqual(t, d, ceiling, "backoff should be capped")
}

func writeTestCerts(t *testing.T, cfg *Config) []string {
	t.Helper()

	certsDir := cfg.CertsDir()
	require.NoError(t, os.MkdirAll(certsDir, 0o700))
	files := []string{"ca.pem", "client.pem", "client-key.pem"}
	for _, name := range files {
		require.NoError(t, os.WriteFile(filepath.Join(certsDir, name), []byte("cert"), 0o600))
	}
	return files
}

func TestConnectionErrorStopsOnDeletedServer(t *testing.T) {
	cfg := &Config{DataDir: t.TempDir(), ServerID: "srv1"}
	a := &Agent{cfg: cfg, logger: slog.Default()}
	files := writeTestCerts(t, cfg)

	canceled := false
	a.handleConnectionError(status.Error(codes.NotFound, "server not found"), func() { canceled = true })

	require.True(t, canceled)
	assert.True(t, a.serverDeleted)
	assert.False(t, a.reEnroll)
	assert.ErrorIs(t, a.runError(), ErrServerDeleted)
	assert.Equal(t, "srv1", cfg.ServerID)
	for _, name := range files {
		_, err := os.Stat(filepath.Join(cfg.CertsDir(), name))
		require.NoError(t, err)
	}
}

func TestConnectionErrorReenrollsOnAuthFailure(t *testing.T) {
	cfg := &Config{DataDir: t.TempDir(), ServerID: "srv1"}
	a := &Agent{cfg: cfg, logger: slog.Default()}
	files := writeTestCerts(t, cfg)

	canceled := false
	a.handleConnectionError(status.Error(codes.Unauthenticated, "bad certificate"), func() { canceled = true })

	require.True(t, canceled)
	assert.False(t, a.serverDeleted)
	assert.True(t, a.reEnroll)
	assert.ErrorIs(t, a.runError(), ErrReEnrollmentNeeded)
	assert.Empty(t, cfg.ServerID)
	for _, name := range files {
		_, err := os.Stat(filepath.Join(cfg.CertsDir(), name))
		require.ErrorIs(t, err, os.ErrNotExist)
	}

	canceled = false
	a.handleConnectionError(status.Error(codes.NotFound, "server not found"), func() { canceled = true })
	require.True(t, canceled)
	assert.True(t, a.serverDeleted)
	assert.False(t, a.reEnroll)
	assert.ErrorIs(t, a.runError(), ErrServerDeleted)
}

func TestEnrollmentRejectionIsTerminal(t *testing.T) {
	assert.ErrorIs(t, enrollmentFailure(status.Error(codes.PermissionDenied, "server was deleted")), ErrServerDeleted)
	assert.NoError(t, enrollmentFailure(status.Error(codes.Unavailable, "manager down")))
}

func TestEnsureEnrolledStopsOnPermissionDenied(t *testing.T) {
	cfg := &Config{DataDir: t.TempDir(), ManagerURL: "localhost:50051"}
	a, err := NewAgent(cfg, "token")
	require.NoError(t, err)
	a.enroll = func(context.Context, string, string) (*agentpb.EnrollResponse, error) {
		return nil, status.Error(codes.PermissionDenied, "server was deleted")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	err = a.ensureEnrolled(ctx)
	require.ErrorIs(t, err, ErrServerDeleted)
}
