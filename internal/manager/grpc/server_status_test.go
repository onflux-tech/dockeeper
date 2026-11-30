package grpc

import (
	"context"
	"errors"
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/onflux-tech/dockeeper/internal/manager/store"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func newServerStatusTestApp(t *testing.T) *tests.TestApp {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := core.NewBaseCollection("servers")
	servers.Fields.Add(
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
		&core.DateField{Name: "last_seen"},
	)
	require.NoError(t, app.Save(servers))

	return app
}

func TestRequireServerReportsDatabaseErrors(t *testing.T) {
	app := newServerStatusTestApp(t)

	require.Equal(t, codes.NotFound, status.Code(requireServer(app, "missing")))

	db, ok := app.ConcurrentDB().(*dbx.DB)
	require.True(t, ok)
	require.NoError(t, db.Close())
	require.Equal(t, codes.Internal, status.Code(requireServer(app, "missing")))
}

func TestHeartbeatStatus(t *testing.T) {
	require.NoError(t, heartbeatStatus(true, nil))
	require.Equal(t, codes.NotFound, status.Code(heartbeatStatus(false, nil)))
	require.Equal(t, codes.Internal, status.Code(heartbeatStatus(false, errors.New("query failed"))))
	require.Equal(t, codes.Internal, status.Code(heartbeatStatus(true, errors.New("save failed"))))
}

func TestHostHandlerReturnsNotFoundAndInternal(t *testing.T) {
	app := newServerStatusTestApp(t)
	h := NewHostHandler(app, store.NewHostStore(app), nil)

	_, err := h.ReportHostInventory(context.Background(), &agentpb.ReportHostInventoryRequest{ServerId: "missing"})
	require.Equal(t, codes.NotFound, status.Code(err))

	db, ok := app.ConcurrentDB().(*dbx.DB)
	require.True(t, ok)
	require.NoError(t, db.Close())
	_, err = h.ReportHostInventory(context.Background(), &agentpb.ReportHostInventoryRequest{ServerId: "missing"})
	require.Equal(t, codes.Internal, status.Code(err))
}
