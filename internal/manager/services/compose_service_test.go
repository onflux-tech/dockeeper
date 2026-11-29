package services

import (
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

func TestResolveStackBuildsComposeRequest(t *testing.T) {
	app, svc := newComposeServiceTestApp(t)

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

func newComposeServiceTestApp(t *testing.T) (*tests.TestApp, *ComposeService) {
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
	)
	require.NoError(t, app.Save(stacks))

	containers := core.NewBaseCollection("containers")
	containers.Fields.Add(
		&core.RelationField{Name: "server", CollectionId: servers.Id, MaxSelect: 1},
		&core.RelationField{Name: "compose_stack", CollectionId: stacks.Id, MaxSelect: 1},
		&core.JSONField{Name: "labels"},
		&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
	)
	require.NoError(t, app.Save(containers))

	return app, NewComposeService(app, nil, nil)
}
