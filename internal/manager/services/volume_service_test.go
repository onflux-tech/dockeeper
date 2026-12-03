package services

import (
	"context"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/store"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func TestCreateVolumeSendsDriverOptions(t *testing.T) {
	app, registry, _ := newComposeServiceTestApp(t)
	svc := NewVolumeService(app, store.NewAuditStore(app), registry, nil)

	serverCol, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)

	server := core.NewRecord(serverCol)
	server.Set("name", "host-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	stream := registerComposeAgent(t, registry, server.Id, func(cmd *agentpb.ChannelCommand) (*agentpb.ChannelCommandResult, error) {
		if cmd.GetInspectVolume() != nil {
			return &agentpb.ChannelCommandResult{
				RequestId: cmd.GetRequestId(),
				Result: &agentpb.ChannelCommandResult_InspectVolume{
					InspectVolume: &agentpb.InspectVolumeResponse{Error: "get data: no such volume"},
				},
			}, nil
		}
		return &agentpb.ChannelCommandResult{
			RequestId: cmd.GetRequestId(),
			Result: &agentpb.ChannelCommandResult_CreateVolume{
				CreateVolume: &agentpb.CreateVolumeResponse{Name: cmd.GetCreateVolume().GetName(), Success: true},
			},
		}, nil
	})

	opts := map[string]string{"addr": "10.0.0.5", "path": "/exports/data"}
	resp, err := svc.CreateVolume(context.Background(), server.Id, "data", "nfs", opts, "user-1", "127.0.0.1")
	require.NoError(t, err)
	require.True(t, resp.GetSuccess())

	commands := stream.sent()
	require.Len(t, commands, 2)
	create := commands[1].GetCreateVolume()
	require.NotNil(t, create)
	assert.Equal(t, "data", create.GetName())
	assert.Equal(t, "nfs", create.GetDriver())
	assert.Equal(t, opts, create.GetDriverOpts())
}
