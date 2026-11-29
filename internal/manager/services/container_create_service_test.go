package services

import (
	"context"
	"testing"

	dockerregistry "github.com/docker/docker/api/types/registry"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/models"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

type recordingCreateDispatcher struct {
	serverID string
	req      *agentpb.ExecuteCommandRequest
}

func (d *recordingCreateDispatcher) Dispatch(_ context.Context, serverID string, req *agentpb.ExecuteCommandRequest) (*agentpb.ExecuteCommandResponse, error) {
	d.serverID = serverID
	d.req = req
	return &agentpb.ExecuteCommandResponse{Success: true}, nil
}

func newContainerCreateTestApp(t *testing.T) (*tests.TestApp, string) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := core.NewBaseCollection("servers")
	servers.Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
		&core.TextField{Name: "ip_address"},
	)
	require.NoError(t, app.Save(servers))

	auditLogs := core.NewBaseCollection("audit_logs")
	auditLogs.Fields.Add(
		&core.TextField{Name: "action", Required: true},
		&core.TextField{Name: "user"},
		&core.TextField{Name: "target_type"},
		&core.TextField{Name: "target_id"},
		&core.JSONField{Name: "details"},
		&core.TextField{Name: "ip_address"},
		&core.DateField{Name: "timestamp"},
		&core.AutodateField{Name: "created", OnCreate: true},
	)
	require.NoError(t, app.Save(auditLogs))

	server := core.NewRecord(servers)
	server.Set("name", "host")
	server.Set("hostname", "host")
	server.Set("status", "online")
	server.Set("ip_address", "127.0.0.1")
	require.NoError(t, app.Save(server))

	return app, server.Id
}

func TestCreateContainerSendsRegistryAuth(t *testing.T) {
	app, serverID := newContainerCreateTestApp(t)

	adapter := NewRegistryAdapter("")
	adapter.SetCredentials(map[string]RegistryCredential{
		"registry-1.docker.io": {Username: "alice", Password: "secret"},
	})

	dispatcher := &recordingCreateDispatcher{}
	svc := NewContainerCreateService(app, dispatcher, store.NewAuditStore(app), adapter)

	result, err := svc.CreateContainer(context.Background(), &models.ContainerSpec{
		ServerID: serverID,
		Name:     "app",
		Image:    "user/repo",
	}, "user", "127.0.0.1")

	require.NoError(t, err)
	require.True(t, result.Success)
	require.NotNil(t, dispatcher.req)
	assert.Equal(t, serverID, dispatcher.serverID)

	auth := dispatcher.req.GetParams()["registry_auth"]
	require.NotEmpty(t, auth)
	cfg, err := dockerregistry.DecodeAuthConfig(auth)
	require.NoError(t, err)
	assert.Equal(t, "alice", cfg.Username)
	assert.Equal(t, "secret", cfg.Password)
}

func TestCreateContainerWithoutCredentialOmitsRegistryAuth(t *testing.T) {
	app, serverID := newContainerCreateTestApp(t)

	dispatcher := &recordingCreateDispatcher{}
	svc := NewContainerCreateService(app, dispatcher, store.NewAuditStore(app), NewRegistryAdapter(""))

	_, err := svc.CreateContainer(context.Background(), &models.ContainerSpec{
		ServerID: serverID,
		Name:     "app",
		Image:    "user/repo",
	}, "user", "127.0.0.1")

	require.NoError(t, err)
	require.NotNil(t, dispatcher.req)
	assert.Equal(t, serverID, dispatcher.serverID)
	_, ok := dispatcher.req.GetParams()["registry_auth"]
	assert.False(t, ok)
}
