package services

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func newHealthSchedulerTestApp(t *testing.T) (*tests.TestApp, string) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := core.NewBaseCollection("servers")
	servers.Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "status"},
	)
	require.NoError(t, app.Save(servers))

	containers := core.NewBaseCollection("containers")
	containers.Fields.Add(
		&core.RelationField{Name: "server", CollectionId: servers.Id, MaxSelect: 1},
		&core.TextField{Name: "container_id"},
		&core.TextField{Name: "status"},
	)
	require.NoError(t, app.Save(containers))

	checks := core.NewBaseCollection("health_checks")
	checks.Fields.Add(
		&core.TextField{Name: "name"},
		&core.RelationField{Name: "server", CollectionId: servers.Id, MaxSelect: 1},
		&core.RelationField{Name: "container", CollectionId: containers.Id, MaxSelect: 1},
		&core.TextField{Name: "target_type"},
		&core.TextField{Name: "app_source"},
		&core.TextField{Name: "app_name"},
		&core.TextField{Name: "check_type"},
		&core.TextField{Name: "host"},
		&core.TextField{Name: "scheme"},
		&core.TextField{Name: "method"},
		&core.TextField{Name: "url_path"},
		&core.NumberField{Name: "port"},
		&core.NumberField{Name: "timeout_seconds"},
		&core.NumberField{Name: "expected_status"},
		&core.TextField{Name: "expected_body"},
		&core.JSONField{Name: "headers"},
		&core.BoolField{Name: "tls_skip_verify"},
		&core.NumberField{Name: "success_threshold"},
		&core.NumberField{Name: "failure_threshold"},
		&core.NumberField{Name: "consecutive_successes"},
		&core.NumberField{Name: "consecutive_failures"},
		&core.TextField{Name: "status"},
		&core.BoolField{Name: "enabled"},
		&core.BoolField{Name: "auto_restart"},
		&core.NumberField{Name: "interval_seconds"},
		&core.NumberField{Name: "max_restarts"},
		&core.NumberField{Name: "restart_window_minutes"},
		&core.DateField{Name: "last_check_at"},
		&core.DateField{Name: "next_check_at"},
		&core.NumberField{Name: "last_success_ms", OnlyInt: true},
		&core.NumberField{Name: "last_status_code", OnlyInt: true},
	)
	require.NoError(t, app.Save(checks))

	logs := core.NewBaseCollection("health_check_logs")
	logs.Fields.Add(
		&core.RelationField{Name: "health_check", CollectionId: checks.Id, MaxSelect: 1},
		&core.NumberField{Name: "status_code"},
		&core.NumberField{Name: "response_time_ms"},
		&core.BoolField{Name: "success"},
		&core.TextField{Name: "error"},
		&core.DateField{Name: "checked_at"},
	)
	require.NoError(t, app.Save(logs))

	hostApps := core.NewBaseCollection("host_apps")
	hostApps.Fields.Add(
		&core.RelationField{Name: "server", CollectionId: servers.Id, MaxSelect: 1},
		&core.TextField{Name: "source"},
		&core.TextField{Name: "name"},
		&core.TextField{Name: "status"},
	)
	require.NoError(t, app.Save(hostApps))

	server := core.NewRecord(servers)
	server.Set("name", "host-a")
	server.Set("status", "online")
	require.NoError(t, app.Save(server))

	return app, server.Id
}

func newHostAppHealthCheck(t *testing.T, app *tests.TestApp, serverID string) *core.Record {
	t.Helper()

	collection, err := app.FindCollectionByNameOrId("health_checks")
	require.NoError(t, err)
	record := core.NewRecord(collection)
	record.Set("name", "nginx http")
	record.Set("server", serverID)
	record.Set("target_type", "host_app")
	record.Set("app_source", "systemd")
	record.Set("app_name", "nginx.service")
	record.Set("check_type", "http")
	record.Set("host", "127.0.0.1")
	record.Set("scheme", "http")
	record.Set("method", "GET")
	record.Set("url_path", "/health")
	record.Set("port", 8080)
	record.Set("timeout_seconds", 5)
	record.Set("expected_status", 200)
	record.Set("expected_body", "ok")
	record.Set("headers", map[string]any{"X-Test": "1"})
	record.Set("tls_skip_verify", true)
	record.Set("success_threshold", 2)
	record.Set("failure_threshold", 2)
	record.Set("status", "unknown")
	record.Set("consecutive_successes", 0)
	record.Set("consecutive_failures", 0)
	record.Set("enabled", true)
	record.Set("interval_seconds", 30)
	require.NoError(t, app.Save(record))
	return record
}

func TestHealthSchedulerHostAppCommand(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)

	command := buildHostHealthCommand(check, 5)
	require.Nil(t, command.GetHealthCheck())

	host := command.GetHostHealthCheck()
	require.NotNil(t, host)
	require.Equal(t, "systemd", host.GetSource())
	require.Equal(t, "nginx.service", host.GetName())
	require.Equal(t, "http", host.GetCheckType())
	require.Equal(t, "127.0.0.1", host.GetHost())
	require.Equal(t, uint32(8080), host.GetPort())
	require.Equal(t, "http", host.GetScheme())
	require.Equal(t, "GET", host.GetMethod())
	require.Equal(t, "/health", host.GetPath())
	require.Equal(t, uint32(5000), host.GetTimeoutMs())
	require.Equal(t, int32(200), host.GetExpectedStatus())
	require.Equal(t, "ok", host.GetExpectedBody())
	require.Equal(t, "1", host.GetHeaders()["X-Test"])
	require.True(t, host.GetTlsSkipVerify())
}

func TestSuccessThresholdDelaysHealthy(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)

	bus := events.NewBus()
	defer bus.Close()
	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, bus)

	scheduler.handleSuccess(check, check.Id, 200, 42)
	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "unknown", reloaded.GetString("status"))
	require.Equal(t, 1, reloaded.GetInt("consecutive_successes"))

	scheduler.handleSuccess(reloaded, check.Id, 200, 42)
	reloaded, err = app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "healthy", reloaded.GetString("status"))
	require.Equal(t, 0, reloaded.GetInt("consecutive_successes"))
}

func TestHostAppFailureUsesHostAppEvent(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)
	check.Set("failure_threshold", 1)
	check.Set("status", "healthy")
	check.Set("auto_restart", false)
	require.NoError(t, app.Save(check))

	bus := events.NewBus()
	defer bus.Close()

	var published []events.Event
	bus.Subscribe(events.HandlerFunc(func(event events.Event) {
		if event.Type == events.HostAppHealthDegraded {
			published = append(published, event)
		}
	}))

	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, bus)
	scheduler.handleFailure(context.Background(), check, check.Id, 0, 0, "boom")

	bus.Close()
	require.Len(t, published, 1)
	require.Equal(t, "host-a", published[0].ServerName)
	require.Equal(t, "nginx.service", published[0].ContainerName)
	require.Equal(t, "systemd", published[0].Details["source"])
	require.Equal(t, "nginx.service", published[0].Details["name"])
}

func TestHostAppAutoRestartIsIgnored(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)
	check.Set("failure_threshold", 1)
	check.Set("status", "healthy")
	check.Set("auto_restart", true)
	require.NoError(t, app.Save(check))

	var logs bytes.Buffer
	previousLogger := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previousLogger) })

	bus := events.NewBus()
	var published []events.Event
	bus.Subscribe(events.HandlerFunc(func(event events.Event) {
		published = append(published, event)
	}))

	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, bus)
	scheduler.handleFailure(context.Background(), check, check.Id, 0, 0, "boom")
	bus.Close()

	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "unhealthy", reloaded.GetString("status"))
	require.True(t, reloaded.GetBool("enabled"))
	require.Empty(t, scheduler.restarts)
	require.NotContains(t, logs.String(), "auto_restart is not supported for host apps")

	types := make([]events.EventType, 0, len(published))
	for _, event := range published {
		types = append(types, event.Type)
	}
	require.Contains(t, types, events.HostAppHealthDegraded)
	require.NotContains(t, types, events.HealthRestart)
	require.NotContains(t, types, events.HealthGaveUp)
}

func TestHealthSchedulerHostAppTarget(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)

	hostApps, err := app.FindCollectionByNameOrId("host_apps")
	require.NoError(t, err)
	appRecord := core.NewRecord(hostApps)
	appRecord.Set("server", serverID)
	appRecord.Set("source", "systemd")
	appRecord.Set("name", "nginx.service")
	appRecord.Set("status", "running")
	require.NoError(t, app.Save(appRecord))

	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, nil)
	command, failure, skip := scheduler.buildCheckCommand(check, 5)
	require.False(t, skip)
	require.Empty(t, failure)
	require.NotNil(t, command.GetHostHealthCheck())
	require.Nil(t, command.GetHealthCheck())
}

func TestHealthSchedulerMissingHostAppFails(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)

	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, nil)
	command, failure, skip := scheduler.buildCheckCommand(check, 5)
	require.False(t, skip)
	require.Nil(t, command)
	require.Equal(t, "host app not found", failure)
}

func TestOfflineServerMarksCheckUnknown(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)

	containers, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)
	container := core.NewRecord(containers)
	container.Set("server", serverID)
	container.Set("container_id", "abc123")
	container.Set("status", "running")
	require.NoError(t, app.Save(container))

	checks, err := app.FindCollectionByNameOrId("health_checks")
	require.NoError(t, err)
	check := core.NewRecord(checks)
	check.Set("name", "offline container")
	check.Set("server", serverID)
	check.Set("container", container.Id)
	check.Set("target_type", "container")
	check.Set("status", "healthy")
	check.Set("failure_threshold", 1)
	check.Set("auto_restart", true)
	check.Set("enabled", true)
	check.Set("interval_seconds", 30)
	check.Set("last_success_ms", 77)
	check.Set("last_status_code", 200)
	require.NoError(t, app.Save(check))

	bus := events.NewBus()
	var published []events.Event
	bus.Subscribe(events.HandlerFunc(func(event events.Event) {
		published = append(published, event)
	}))

	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), channel.NewRegistry(app, nil), bus)
	scheduler.executeCheck(context.Background(), check.Id)
	bus.Close()

	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	assert.Equal(t, "unknown", reloaded.GetString("status"))
	assert.Equal(t, 0, reloaded.GetInt("consecutive_failures"))
	assert.Equal(t, 77, reloaded.GetInt("last_success_ms"))
	assert.Equal(t, 200, reloaded.GetInt("last_status_code"))
	require.False(t, reloaded.GetDateTime("last_check_at").IsZero())
	require.False(t, reloaded.GetDateTime("next_check_at").IsZero())

	logs, err := app.FindRecordsByFilter("health_check_logs", "", "", 0, 0)
	require.NoError(t, err)
	assert.Empty(t, logs)
	assert.Empty(t, published)

	require.Len(t, scheduler.heap, 1)
	require.Equal(t, check.Id, scheduler.heap[0].checkID)
}

func TestContainerSuccessThresholdDelaysHealthy(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	collection, err := app.FindCollectionByNameOrId("health_checks")
	require.NoError(t, err)
	check := core.NewRecord(collection)
	check.Set("name", "container http")
	check.Set("server", serverID)
	check.Set("target_type", "container")
	check.Set("success_threshold", 2)
	check.Set("status", "unknown")
	check.Set("consecutive_successes", 0)
	require.NoError(t, app.Save(check))

	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, nil)
	scheduler.handleSuccess(check, check.Id, 200, 42)
	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "unknown", reloaded.GetString("status"))
	require.Equal(t, 1, reloaded.GetInt("consecutive_successes"))

	scheduler.handleSuccess(reloaded, check.Id, 200, 42)
	reloaded, err = app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "healthy", reloaded.GetString("status"))
}

func healthCheckWithLastResponse(t *testing.T, app *tests.TestApp, serverID string, failureThreshold int) *core.Record {
	t.Helper()

	check := newHostAppHealthCheck(t, app, serverID)
	check.Set("failure_threshold", failureThreshold)
	check.Set("success_threshold", 1)
	check.Set("status", "healthy")
	check.Set("last_success_ms", 40)
	check.Set("last_status_code", 200)
	require.NoError(t, app.Save(check))
	return check
}

func TestHandleSuccessStoresLastResponse(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)
	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, nil)

	scheduler.handleSuccess(check, check.Id, 201, 133)

	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, 133, reloaded.GetInt("last_success_ms"))
	require.Equal(t, 201, reloaded.GetInt("last_status_code"))
}

func TestHandleSuccessBelowThresholdStillStoresLastResponse(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := newHostAppHealthCheck(t, app, serverID)
	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, nil)

	scheduler.handleSuccess(check, check.Id, 200, 55)

	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "unknown", reloaded.GetString("status"))
	require.Equal(t, 55, reloaded.GetInt("last_success_ms"))
	require.Equal(t, 200, reloaded.GetInt("last_status_code"))
}

func TestHandleFailureWithStatusCodeKeepsLastSuccessMs(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := healthCheckWithLastResponse(t, app, serverID, 1)
	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, events.NewBus())

	scheduler.handleFailure(context.Background(), check, check.Id, 502, 3003, "bad gateway")

	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "unhealthy", reloaded.GetString("status"))
	require.Equal(t, 40, reloaded.GetInt("last_success_ms"))
	require.Equal(t, 502, reloaded.GetInt("last_status_code"))
}

func TestHandleFailureBelowThresholdKeepsHealthyLastSuccessMs(t *testing.T) {
	app, serverID := newHealthSchedulerTestApp(t)
	check := healthCheckWithLastResponse(t, app, serverID, 3)
	scheduler := NewHealthScheduler(app, store.NewHealthStore(app), nil, nil)

	scheduler.handleFailure(context.Background(), check, check.Id, 503, 3003, "unavailable")

	reloaded, err := app.FindRecordById("health_checks", check.Id)
	require.NoError(t, err)
	require.Equal(t, "healthy", reloaded.GetString("status"))
	require.Equal(t, 1, reloaded.GetInt("consecutive_failures"))
	require.Equal(t, 40, reloaded.GetInt("last_success_ms"))
	require.Equal(t, 503, reloaded.GetInt("last_status_code"))
}

type scriptedAgentStream struct {
	grpc.ServerStream
	agent *channel.AgentChannel
	reply func() (*agentpb.ChannelCommandResult, error)
}

func (s *scriptedAgentStream) Send(msg *agentpb.OpenChannelResponse) error {
	result, err := s.reply()
	if err != nil {
		return err
	}
	result.RequestId = msg.GetCommand().GetRequestId()
	s.agent.DeliverCommandResult(result)
	return nil
}

func (s *scriptedAgentStream) Recv() (*agentpb.OpenChannelRequest, error) {
	return nil, io.EOF
}

func connectScriptedAgent(app core.App, serverID string, reply func() (*agentpb.ChannelCommandResult, error)) *channel.Registry {
	stream := &scriptedAgentStream{reply: reply}
	stream.agent = channel.NewAgentChannel(serverID, stream)
	registry := channel.NewRegistry(app, nil)
	registry.Register(serverID, stream.agent)
	return registry
}

func hostHealthReply(success bool, statusCode int32, responseMs uint32) func() (*agentpb.ChannelCommandResult, error) {
	return func() (*agentpb.ChannelCommandResult, error) {
		return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_HostHealthCheck{
			HostHealthCheck: &agentpb.HostHealthCheckResult{Success: success, StatusCode: statusCode, ResponseTimeMs: responseMs},
		}}, nil
	}
}

func TestExecuteCheckStoresTheLastResponse(t *testing.T) {
	cases := []struct {
		name          string
		reply         func() (*agentpb.ChannelCommandResult, error)
		withHostApp   bool
		wantSuccessMs int
		wantCode      int
	}{
		{"success", hostHealthReply(true, 204, 87), true, 87, 204},
		{"failure with a status code", hostHealthReply(false, 500, 15), true, 40, 500},
		{"channel error", func() (*agentpb.ChannelCommandResult, error) { return nil, errors.New("closed") }, true, 40, 200},
		{"agent error", func() (*agentpb.ChannelCommandResult, error) {
			return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_Error{
				Error: &agentpb.ChannelCommandError{Message: "denied"},
			}}, nil
		}, true, 40, 200},
		{"unexpected result type", func() (*agentpb.ChannelCommandResult, error) {
			return &agentpb.ChannelCommandResult{Result: &agentpb.ChannelCommandResult_HealthCheck{
				HealthCheck: &agentpb.ExecuteHealthCheckResponse{Success: true},
			}}, nil
		}, true, 40, 200},
		{"command cannot be built", hostHealthReply(true, 204, 87), false, 40, 200},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app, serverID := newHealthSchedulerTestApp(t)
			check := healthCheckWithLastResponse(t, app, serverID, 3)
			if tc.withHostApp {
				hostApps, err := app.FindCollectionByNameOrId("host_apps")
				require.NoError(t, err)
				hostApp := core.NewRecord(hostApps)
				hostApp.Set("server", serverID)
				hostApp.Set("source", "systemd")
				hostApp.Set("name", "nginx.service")
				require.NoError(t, app.Save(hostApp))
			}
			registry := connectScriptedAgent(app, serverID, tc.reply)
			scheduler := NewHealthScheduler(app, store.NewHealthStore(app), registry, nil)

			scheduler.executeCheck(context.Background(), check.Id)

			reloaded, err := app.FindRecordById("health_checks", check.Id)
			require.NoError(t, err)
			require.Equal(t, tc.wantSuccessMs, reloaded.GetInt("last_success_ms"))
			require.Equal(t, tc.wantCode, reloaded.GetInt("last_status_code"))
			require.False(t, reloaded.GetDateTime("last_check_at").IsZero())
		})
	}
}
