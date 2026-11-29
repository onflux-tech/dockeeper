package services

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/metadata"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func TestResolveStackBuildsComposeRequest(t *testing.T) {
	app, _, svc := newComposeServiceTestApp(t)

	serverCol, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	stackCol, err := app.FindCollectionByNameOrId("compose_stacks")
	require.NoError(t, err)
	containerCol, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)

	server := core.NewRecord(serverCol)
	server.Set("name", "host-a")
	server.Set("hostname", "host-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	managed := core.NewRecord(stackCol)
	managed.Set("server", server.Id)
	managed.Set("name", "managed-app")
	managed.Set("yaml_content", "services:\n  app:\n    image: nginx:1.27\n")
	managed.Set("status", "stopped")
	managed.Set("source", "managed")
	require.NoError(t, app.Save(managed))

	imported := core.NewRecord(stackCol)
	imported.Set("server", server.Id)
	imported.Set("name", "imported-app")
	imported.Set("yaml_content", "services:\n  db:\n    image: postgres:16\n")
	imported.Set("status", "running")
	imported.Set("source", "imported")
	require.NoError(t, app.Save(imported))

	container := core.NewRecord(containerCol)
	container.Set("server", server.Id)
	container.Set("compose_stack", imported.Id)
	container.Set("labels", map[string]any{
		"com.docker.compose.project.working_dir":  "/srv/imported",
		"com.docker.compose.project.config_files": "/srv/imported/compose.yaml,/srv/imported/override.yaml",
	})
	require.NoError(t, app.Save(container))

	_, managedInfo, err := svc.ResolveStack(managed.Id)
	require.NoError(t, err)
	managedReq := managedInfo.Request()
	require.Equal(t, "managed-app", managedReq.GetProjectName())
	require.Equal(t, "services:\n  app:\n    image: nginx:1.27\n", managedReq.GetYamlContent())
	require.Empty(t, managedReq.GetWorkingDir())
	require.Empty(t, managedReq.GetFiles())

	_, importedInfo, err := svc.ResolveStack(imported.Id)
	require.NoError(t, err)
	importedReq := importedInfo.Request()
	require.Equal(t, "imported-app", importedReq.GetProjectName())
	require.Equal(t, "/srv/imported", importedReq.GetWorkingDir())
	require.Equal(t, []string{"/srv/imported/compose.yaml", "/srv/imported/override.yaml"}, importedReq.GetFiles())
	require.Empty(t, importedReq.GetYamlContent())
}

func TestImportStacksSkipsManaged(t *testing.T) {
	app, registry, svc := newComposeServiceTestApp(t)

	serverCol, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	stackCol, err := app.FindCollectionByNameOrId("compose_stacks")
	require.NoError(t, err)
	containerCol, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)

	server := core.NewRecord(serverCol)
	server.Set("name", "host-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	emptySource := core.NewRecord(stackCol)
	emptySource.Set("server", server.Id)
	emptySource.Set("name", "app-empty")
	emptySource.Set("yaml_content", "services:\n  web:\n    image: nginx:1.29\n")
	emptySource.Set("status", "running")
	emptySource.Set("services_count", 3)
	require.NoError(t, app.Save(emptySource))

	literalManaged := core.NewRecord(stackCol)
	literalManaged.Set("server", server.Id)
	literalManaged.Set("name", "app-managed")
	literalManaged.Set("yaml_content", "services:\n  web:\n    image: nginx:1.29\n")
	literalManaged.Set("status", "running")
	literalManaged.Set("services_count", 2)
	literalManaged.Set("source", "managed")
	require.NoError(t, app.Save(literalManaged))

	for _, pair := range []struct{ name, stackID string }{
		{name: "app-empty", stackID: emptySource.Id},
		{name: "app-managed", stackID: literalManaged.Id},
	} {
		container := core.NewRecord(containerCol)
		container.Set("server", server.Id)
		container.Set("compose_project", pair.name)
		container.Set("compose_service", "web")
		container.Set("compose_stack", pair.stackID)
		container.Set("labels", map[string]any{
			"com.docker.compose.project.working_dir":  "/srv/" + pair.name,
			"com.docker.compose.project.config_files": "/srv/" + pair.name + "/compose.yaml",
		})
		require.NoError(t, app.Save(container))
	}

	stream := registerComposeAgent(t, registry, server.Id, nil)

	results, err := svc.ImportStacks(server.Id)
	require.NoError(t, err)
	require.Len(t, results, 2)
	for i, name := range []string{"app-empty", "app-managed"} {
		require.Equal(t, name, results[i].Name)
		require.Equal(t, StackImportSkipped, results[i].Status)
	}
	require.Equal(t, emptySource.Id, results[0].ID)
	require.Equal(t, literalManaged.Id, results[1].ID)
	require.Empty(t, stream.sent())

	for _, record := range []*core.Record{emptySource, literalManaged} {
		stored, err := app.FindRecordById("compose_stacks", record.Id)
		require.NoError(t, err)
		require.Equal(t, record.GetString("source"), stored.GetString("source"))
		require.Equal(t, record.GetString("yaml_content"), stored.GetString("yaml_content"))
		require.Equal(t, record.GetString("status"), stored.GetString("status"))
		require.Equal(t, record.GetInt("services_count"), stored.GetInt("services_count"))
	}
}

func TestImportStacksReportsEachStack(t *testing.T) {
	app, registry, svc := newComposeServiceTestApp(t)

	serverCol, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	containerCol, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)

	server := core.NewRecord(serverCol)
	server.Set("name", "host-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	for _, name := range []string{"broken-app", "good-app", "unreachable-app"} {
		container := core.NewRecord(containerCol)
		container.Set("server", server.Id)
		container.Set("compose_project", name)
		container.Set("compose_service", "web")
		require.NoError(t, app.Save(container))
	}

	registerComposeAgent(t, registry, server.Id, func(cmd *agentpb.ChannelCommand) (*agentpb.ChannelCommandResult, error) {
		switch cmd.GetComposeConfig().GetProjectName() {
		case "broken-app":
			return &agentpb.ChannelCommandResult{
				RequestId: cmd.GetRequestId(),
				Result: &agentpb.ChannelCommandResult_Error{
					Error: &agentpb.ChannelCommandError{Message: "docker compose config: exit status 1"},
				},
			}, nil
		case "unreachable-app":
			return nil, errors.New("channel closed")
		default:
			return &agentpb.ChannelCommandResult{
				RequestId: cmd.GetRequestId(),
				Result: &agentpb.ChannelCommandResult_ComposeConfig{
					ComposeConfig: &agentpb.ComposeConfigResponse{YamlContent: "services:\n  web:\n    image: nginx:1.29\n"},
				},
			}, nil
		}
	})

	results, err := svc.ImportStacks(server.Id)
	require.NoError(t, err)
	require.Len(t, results, 3)

	require.Equal(t, "broken-app", results[0].Name)
	require.Equal(t, StackImportFailed, results[0].Status)
	require.Equal(t, "compose config: docker compose config: exit status 1", results[0].Error)

	require.Equal(t, "good-app", results[1].Name)
	require.Equal(t, StackImportImported, results[1].Status)
	require.Empty(t, results[1].Error)

	require.Equal(t, "unreachable-app", results[2].Name)
	require.Equal(t, StackImportFailed, results[2].Status)
	require.Equal(t, "compose config: send command: channel closed", results[2].Error)

	good, err := app.FindRecordsByFilter("compose_stacks", "name = {:name}", "", 1, 0, map[string]any{"name": "good-app"})
	require.NoError(t, err)
	require.Len(t, good, 1)
	require.Equal(t, "imported", good[0].GetString("source"))
	require.Equal(t, "services:\n  web:\n    image: nginx:1.29\n", good[0].GetString("yaml_content"))
	require.Equal(t, results[1].ID, good[0].Id)

	for _, name := range []string{"broken-app", "unreachable-app"} {
		failed, err := app.FindRecordsByFilter("compose_stacks", "name = {:name}", "", 1, 0, map[string]any{"name": name})
		require.NoError(t, err)
		require.Len(t, failed, 1)
		require.Equal(t, "imported", failed[0].GetString("source"))
		require.Equal(t, "running", failed[0].GetString("status"))
		require.Empty(t, failed[0].GetString("yaml_content"))
	}
}

func TestImportStacksRefreshesImported(t *testing.T) {
	app, registry, svc := newComposeServiceTestApp(t)

	serverCol, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)
	stackCol, err := app.FindCollectionByNameOrId("compose_stacks")
	require.NoError(t, err)
	containerCol, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)

	server := core.NewRecord(serverCol)
	server.Set("name", "host-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	stack := core.NewRecord(stackCol)
	stack.Set("server", server.Id)
	stack.Set("name", "db-app")
	stack.Set("yaml_content", "services:\n  db:\n    image: postgres:15\n")
	stack.Set("status", "stopped")
	stack.Set("source", "imported")
	require.NoError(t, app.Save(stack))

	container := core.NewRecord(containerCol)
	container.Set("server", server.Id)
	container.Set("compose_project", "db-app")
	container.Set("compose_service", "db")
	require.NoError(t, app.Save(container))

	fail := false
	registerComposeAgent(t, registry, server.Id, func(cmd *agentpb.ChannelCommand) (*agentpb.ChannelCommandResult, error) {
		if fail {
			return &agentpb.ChannelCommandResult{
				RequestId: cmd.GetRequestId(),
				Result: &agentpb.ChannelCommandResult_Error{
					Error: &agentpb.ChannelCommandError{Message: "no configuration file provided"},
				},
			}, nil
		}
		return &agentpb.ChannelCommandResult{
			RequestId: cmd.GetRequestId(),
			Result: &agentpb.ChannelCommandResult_ComposeConfig{
				ComposeConfig: &agentpb.ComposeConfigResponse{YamlContent: "services:\n  db:\n    image: postgres:16\n"},
			},
		}, nil
	})

	results, err := svc.ImportStacks(server.Id)
	require.NoError(t, err)
	require.Len(t, results, 1)
	require.Equal(t, StackImportImported, results[0].Status)
	require.Equal(t, stack.Id, results[0].ID)

	stored, err := app.FindRecordById("compose_stacks", stack.Id)
	require.NoError(t, err)
	require.Equal(t, "imported", stored.GetString("source"))
	require.Equal(t, "services:\n  db:\n    image: postgres:16\n", stored.GetString("yaml_content"))

	linked, err := app.FindRecordById("containers", container.Id)
	require.NoError(t, err)
	require.Equal(t, stack.Id, linked.GetString("compose_stack"))

	fail = true

	results, err = svc.ImportStacks(server.Id)
	require.NoError(t, err)
	require.Len(t, results, 1)
	require.Equal(t, StackImportFailed, results[0].Status)
	require.Equal(t, "compose config: no configuration file provided", results[0].Error)
	require.Equal(t, stack.Id, results[0].ID)

	stored, err = app.FindRecordById("compose_stacks", stack.Id)
	require.NoError(t, err)
	require.Equal(t, "imported", stored.GetString("source"))
	require.Equal(t, "services:\n  db:\n    image: postgres:16\n", stored.GetString("yaml_content"))
	require.Equal(t, "stopped", stored.GetString("status"))
}

func TestImportStacksRequiresChannel(t *testing.T) {
	app, _, svc := newComposeServiceTestApp(t)

	serverCol, err := app.FindCollectionByNameOrId("servers")
	require.NoError(t, err)

	server := core.NewRecord(serverCol)
	server.Set("name", "host-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	_, err = svc.ImportStacks(server.Id)
	require.Equal(t, ErrServerOffline, err)
}

func registerComposeAgent(t *testing.T, registry *channel.Registry, serverID string, respond func(*agentpb.ChannelCommand) (*agentpb.ChannelCommandResult, error)) *composeConfigStream {
	t.Helper()

	stream := &composeConfigStream{ctx: context.Background(), respond: respond}
	agent := channel.NewAgentChannel(serverID, stream)
	stream.channel = agent
	t.Cleanup(agent.Close)
	registry.Register(serverID, agent)

	return stream
}

type composeConfigStream struct {
	ctx     context.Context
	channel *channel.AgentChannel
	mu      sync.Mutex
	cmds    []*agentpb.ChannelCommand
	respond func(*agentpb.ChannelCommand) (*agentpb.ChannelCommandResult, error)
}

func (s *composeConfigStream) Send(msg *agentpb.OpenChannelResponse) error {
	cmd := msg.GetCommand()
	if cmd == nil {
		return nil
	}

	s.mu.Lock()
	s.cmds = append(s.cmds, cmd)
	s.mu.Unlock()

	if s.respond == nil {
		return nil
	}
	result, err := s.respond(cmd)
	if err != nil {
		return err
	}
	if result != nil {
		s.channel.DeliverCommandResult(result)
	}
	return nil
}

func (s *composeConfigStream) sent() []*agentpb.ChannelCommand {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]*agentpb.ChannelCommand(nil), s.cmds...)
}

func (s *composeConfigStream) Recv() (*agentpb.OpenChannelRequest, error) {
	<-s.ctx.Done()
	return nil, s.ctx.Err()
}

func (s *composeConfigStream) SetHeader(metadata.MD) error  { return nil }
func (s *composeConfigStream) SendHeader(metadata.MD) error { return nil }
func (s *composeConfigStream) SetTrailer(metadata.MD)       {}
func (s *composeConfigStream) Context() context.Context     { return s.ctx }
func (s *composeConfigStream) SendMsg(any) error            { return nil }
func (s *composeConfigStream) RecvMsg(any) error            { return nil }

func newComposeServiceTestApp(t *testing.T) (*tests.TestApp, *channel.Registry, *ComposeService) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := core.NewBaseCollection("servers")
	servers.Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
	)
	require.NoError(t, app.Save(servers))

	stacks := core.NewBaseCollection("compose_stacks")
	stacks.Fields.Add(
		&core.RelationField{Name: "server", CollectionId: servers.Id, MaxSelect: 1},
		&core.TextField{Name: "name"},
		&core.TextField{Name: "yaml_content"},
		&core.TextField{Name: "status"},
		&core.TextField{Name: "source"},
		&core.NumberField{Name: "services_count"},
	)
	require.NoError(t, app.Save(stacks))

	containers := core.NewBaseCollection("containers")
	containers.Fields.Add(
		&core.RelationField{Name: "server", CollectionId: servers.Id, MaxSelect: 1},
		&core.RelationField{Name: "compose_stack", CollectionId: stacks.Id, MaxSelect: 1},
		&core.TextField{Name: "compose_project"},
		&core.TextField{Name: "compose_service"},
		&core.JSONField{Name: "labels"},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	require.NoError(t, app.Save(containers))

	registry := channel.NewRegistry(app, nil)

	return app, registry, NewComposeService(app, nil, registry)
}
