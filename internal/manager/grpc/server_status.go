package grpc

import (
	"database/sql"
	"errors"

	"github.com/pocketbase/pocketbase/core"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func requireServer(app core.App, serverID string) error {
	_, err := app.FindRecordById(constants.CollServers, serverID)
	if err == nil {
		return nil
	}
	if errors.Is(err, sql.ErrNoRows) {
		return status.Error(codes.NotFound, "server not found")
	}
	return status.Error(codes.Internal, "failed to check server")
}

func heartbeatStatus(found bool, err error) error {
	if err != nil {
		return status.Error(codes.Internal, "failed to update server heartbeat")
	}
	if !found {
		return status.Error(codes.NotFound, "server not found")
	}
	return nil
}
