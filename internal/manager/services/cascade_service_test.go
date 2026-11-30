package services

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/manager/hooks"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func newCascadeFixture(t *testing.T) (*tests.TestApp, *core.Record, *core.Record) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	servers := collectionWith(t, app, "servers",
		&core.TextField{Name: "name", Required: true},
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "status"},
	)
	server := saveCascadeRecord(t, app, "servers", map[string]any{
		"name":     "srv-a",
		"hostname": "srv-a",
		"status":   "online",
	})

	collectionWith(t, app, "containers",
		relationTo(servers, "server", true),
		&core.TextField{Name: "container_id", Required: true},
		&core.TextField{Name: "name", Required: true},
		&core.TextField{Name: "image", Required: true},
		&core.TextField{Name: "status", Required: true},
	)

	collectionWith(t, app, "volumes", relationTo(servers, "server", true), &core.TextField{Name: "name", Required: true})
	collectionWith(t, app, "images", relationTo(servers, "server", true), &core.TextField{Name: "image_id", Required: true})
	collectionWith(t, app, "networks", relationTo(servers, "server", true), &core.TextField{Name: "network_id", Required: true})
	collectionWith(t, app, "compose_stacks", relationTo(servers, "server", true), &core.TextField{Name: "name", Required: true})

	collectionWith(t, app, "host_apps",
		relationTo(servers, "server", true),
		&core.TextField{Name: "source"},
		&core.TextField{Name: "name", Required: true},
	)
	collectionWith(t, app, "host_processes",
		relationTo(servers, "server", true),
		&core.NumberField{Name: "pid", Required: true},
	)
	collectionWith(t, app, "host_app_metrics_raw",
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)
	collectionWith(t, app, "server_connectivity_raw",
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)

	instances := collectionWith(t, app, "proxy_instances",
		relationTo(servers, "server", true),
		&core.TextField{Name: "kind"},
		&core.TextField{Name: "source"},
	)
	collectionWith(t, app, "proxy_routes",
		relationTo(instances, "instance", true),
		relationTo(servers, "server", true),
	)

	collectionWith(t, app, "health_checks",
		relationTo(servers, "server", true),
		&core.TextField{Name: "name", Required: true},
	)

	containers, err := app.FindCollectionByNameOrId("containers")
	require.NoError(t, err)
	collectionWith(t, app, "terminal_sessions",
		relationTo(containers, "container", true),
		relationTo(servers, "server", true),
	)

	collectionWith(t, app, "server_metrics_raw",
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)
	collectionWith(t, app, "server_metrics_hourly",
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)
	collectionWith(t, app, "server_metrics_daily",
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)
	collectionWith(t, app, "container_metrics_raw",
		relationTo(containers, "container", true),
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)
	collectionWith(t, app, "container_metrics_hourly",
		relationTo(containers, "container", true),
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)
	collectionWith(t, app, "container_metrics_daily",
		relationTo(containers, "container", true),
		relationTo(servers, "server", true),
		&core.DateField{Name: "timestamp", Required: true},
	)

	policies := collectionWith(t, app, "backup_policies",
		relationTo(servers, "server", true),
		&core.TextField{Name: "volume"},
		&core.TextField{Name: "target_type"},
		&core.TextField{Name: "s3_bucket"},
		&core.TextField{Name: "s3_prefix"},
	)
	collectionWith(t, app, "backup_records",
		relationTo(policies, "policy", true),
		relationTo(servers, "server", true),
		&core.TextField{Name: "status", Required: true},
	)

	channels := collectionWith(t, app, "notification_channels",
		&core.TextField{Name: "name", Required: true},
		&core.TextField{Name: "type", Required: true},
		&core.JSONField{Name: "config", Required: true},
	)
	alerts := collectionWith(t, app, "alert_rules",
		&core.TextField{Name: "name", Required: true},
		&core.TextField{Name: "metric", Required: true},
		&core.TextField{Name: "operator", Required: true},
		&core.NumberField{Name: "threshold", Required: true},
		&core.TextField{Name: "target_type", Required: true},
		&core.TextField{Name: "target_id"},
	)
	collectionWith(t, app, "notification_logs",
		relationTo(channels, "channel", true),
		relationTo(alerts, "alert_rule", false),
		&core.TextField{Name: "status", Required: true},
	)

	collectionWith(t, app, "traefik_routes",
		relationTo(servers, "server", true),
		&core.TextField{Name: "name", Required: true},
	)

	collectionWith(t, app, "deleted_servers",
		&core.TextField{Name: "server_id", Required: true},
		&core.TextField{Name: "hostname", Required: true},
		&core.DateField{Name: "deleted_at", Required: true},
	)

	collectionWith(t, app, "audit_logs",
		&core.TextField{Name: "action"},
		&core.TextField{Name: "user"},
		&core.TextField{Name: "target_type"},
		&core.TextField{Name: "target_id"},
		&core.TextField{Name: "ip_address"},
		&core.JSONField{Name: "details"},
		&core.DateField{Name: "timestamp"},
	)

	channel := saveCascadeRecord(t, app, "notification_channels", map[string]any{
		"name":   "ops",
		"type":   "webhook",
		"config": map[string]any{"url": "https://example.test/hook"},
	})

	return app, server, channel
}

func collectionWith(t *testing.T, app core.App, name string, fields ...core.Field) *core.Collection {
	t.Helper()

	collection := core.NewBaseCollection(name)
	collection.Fields.Add(fields...)
	require.NoError(t, app.Save(collection))
	return collection
}

func relationTo(target *core.Collection, name string, cascade bool) *core.RelationField {
	return &core.RelationField{
		Name:          name,
		CollectionId:  target.Id,
		MaxSelect:     1,
		Required:      true,
		CascadeDelete: cascade,
	}
}

func saveCascadeRecord(t *testing.T, app core.App, collection string, values map[string]any) *core.Record {
	t.Helper()

	col, err := app.FindCollectionByNameOrId(collection)
	require.NoError(t, err)

	record := core.NewRecord(col)
	for key, value := range values {
		record.Set(key, value)
	}
	require.NoError(t, app.Save(record))
	return record
}

func seedContainer(t *testing.T, app core.App, server *core.Record, name string) *core.Record {
	t.Helper()

	return saveCascadeRecord(t, app, "containers", map[string]any{
		"server":       server.Id,
		"container_id": name,
		"name":         name,
		"image":        "nginx:latest",
		"status":       "running",
	})
}

func TestPreviewServerDeleteCountsAllResources(t *testing.T) {
	app, server, channel := newCascadeFixture(t)
	container := seedContainer(t, app, server, "web")

	hostApp := saveCascadeRecord(t, app, "host_apps", map[string]any{"server": server.Id, "source": "systemd", "name": "worker-1"})
	saveCascadeRecord(t, app, "host_apps", map[string]any{"server": server.Id, "source": "systemd", "name": "worker-2"})

	for i := 1; i <= 3; i++ {
		saveCascadeRecord(t, app, "host_processes", map[string]any{"server": server.Id, "pid": i})
	}
	for i := 0; i < 3; i++ {
		saveCascadeRecord(t, app, "host_app_metrics_raw", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	}
	for i := 0; i < 2; i++ {
		saveCascadeRecord(t, app, "server_connectivity_raw", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	}

	instances := make([]*core.Record, 0, 2)
	for _, kind := range []string{"traefik", "nginx"} {
		instance := saveCascadeRecord(t, app, "proxy_instances", map[string]any{"server": server.Id, "kind": kind, "source": "systemd"})
		instances = append(instances, instance)
		for j := 0; j < 2; j++ {
			saveCascadeRecord(t, app, "proxy_routes", map[string]any{"instance": instance.Id, "server": server.Id})
		}
	}
	saveCascadeRecord(t, app, "proxy_routes", map[string]any{"instance": instances[0].Id, "server": server.Id})

	for i := 0; i < 2; i++ {
		saveCascadeRecord(t, app, "traefik_routes", map[string]any{"server": server.Id, "name": fmt.Sprintf("route-%d", i)})
	}
	for i := 0; i < 4; i++ {
		saveCascadeRecord(t, app, "health_checks", map[string]any{"server": server.Id, "name": fmt.Sprintf("check-%d", i)})
	}

	for i := 0; i < 5; i++ {
		saveCascadeRecord(t, app, "server_metrics_raw", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	}
	for i := 0; i < 2; i++ {
		saveCascadeRecord(t, app, "server_metrics_hourly", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	}
	saveCascadeRecord(t, app, "server_metrics_daily", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	for i := 0; i < 2; i++ {
		saveCascadeRecord(t, app, "container_metrics_raw", map[string]any{"server": server.Id, "container": container.Id, "timestamp": time.Now().UTC()})
	}
	saveCascadeRecord(t, app, "container_metrics_hourly", map[string]any{"server": server.Id, "container": container.Id, "timestamp": time.Now().UTC()})
	saveCascadeRecord(t, app, "container_metrics_daily", map[string]any{"server": server.Id, "container": container.Id, "timestamp": time.Now().UTC()})

	saveCascadeRecord(t, app, "terminal_sessions", map[string]any{"server": server.Id, "container": container.Id})

	volumePolicy := saveCascadeRecord(t, app, "backup_policies", map[string]any{"server": server.Id, "volume": "data", "target_type": "volume"})
	saveCascadeRecord(t, app, "backup_records", map[string]any{"server": server.Id, "policy": volumePolicy.Id, "status": "success"})
	hostPolicy := saveCascadeRecord(t, app, "backup_policies", map[string]any{"server": server.Id, "target_type": "host_app"})
	saveCascadeRecord(t, app, "backup_records", map[string]any{"server": server.Id, "policy": hostPolicy.Id, "status": "success"})

	alerts := []string{
		saveCascadeRecord(t, app, "alert_rules", map[string]any{"name": "server-cpu", "metric": "cpu_percent", "operator": "gt", "threshold": 90, "target_type": "server", "target_id": server.Id}).Id,
		saveCascadeRecord(t, app, "alert_rules", map[string]any{"name": "container-cpu", "metric": "cpu_percent", "operator": "gt", "threshold": 90, "target_type": "container", "target_id": container.Id}).Id,
		saveCascadeRecord(t, app, "alert_rules", map[string]any{"name": "app-cpu", "metric": "cpu_percent", "operator": "gt", "threshold": 90, "target_type": "host_app", "target_id": hostApp.Id}).Id,
	}
	for _, alertID := range alerts {
		saveCascadeRecord(t, app, "notification_logs", map[string]any{"channel": channel.Id, "alert_rule": alertID, "status": "sent"})
	}

	preview, err := NewCascadeService(app, store.NewAuditStore(app), nil).PreviewServerDelete(server.Id)
	require.NoError(t, err)

	require.Equal(t, int64(1), preview.Impact.Containers.Deletable)
	require.Equal(t, int64(2), preview.Impact.HostApps.Deletable)
	require.Equal(t, int64(3), preview.Impact.HostProcesses.Deletable)
	require.Equal(t, int64(2), preview.Impact.ConnectivitySamples.Deletable)
	require.Equal(t, int64(2), preview.Impact.ProxyInstances.Deletable)
	require.Equal(t, int64(5), preview.Impact.ProxyRoutes.Deletable)
	require.Equal(t, int64(2), preview.Impact.TraefikRoutes.Deletable)
	require.Equal(t, int64(4), preview.Impact.HealthChecks.Deletable)
	require.Equal(t, int64(15), preview.Impact.MetricsRecords.Deletable)
	require.Equal(t, int64(1), preview.Impact.TerminalSessions.Deletable)
	require.Equal(t, int64(2), preview.Impact.BackupPolicies.Deletable)
	require.Equal(t, int64(2), preview.Impact.BackupRecords.Deletable)
	require.Equal(t, int64(3), preview.Impact.AlertRules.Deletable)
	require.Equal(t, int64(3), preview.Impact.NotificationLogs.Deletable)
}

func TestPreviewServerDeleteIgnoresLegacy999Limit(t *testing.T) {
	app, server, _ := newCascadeFixture(t)

	var last *core.Record
	for i := 0; i < 1005; i++ {
		last = seedContainer(t, app, server, fmt.Sprintf("container-%d", i))
	}

	saveCascadeRecord(t, app, "alert_rules", map[string]any{
		"name": "last-container", "metric": "cpu_percent", "operator": "gt",
		"threshold": 90, "target_type": "container", "target_id": last.Id,
	})
	saveCascadeRecord(t, app, "terminal_sessions", map[string]any{"server": server.Id, "container": last.Id})
	for i := 0; i < 1005; i++ {
		saveCascadeRecord(t, app, "server_connectivity_raw", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	}

	preview, err := NewCascadeService(app, store.NewAuditStore(app), nil).PreviewServerDelete(server.Id)
	require.NoError(t, err)

	require.Equal(t, int64(1005), preview.Impact.Containers.Deletable)
	require.Equal(t, int64(1), preview.Impact.AlertRules.Deletable)
	require.Equal(t, int64(1), preview.Impact.TerminalSessions.Deletable)
	require.Equal(t, int64(1005), preview.Impact.ConnectivitySamples.Deletable)
}

func TestExecuteServerCascadeRemovesNewCollections(t *testing.T) {
	app, server, channel := newCascadeFixture(t)
	hooks.RegisterServerDeleteMarker(app)

	container := seedContainer(t, app, server, "web")
	hostApp := saveCascadeRecord(t, app, "host_apps", map[string]any{"server": server.Id, "source": "systemd", "name": "worker"})
	saveCascadeRecord(t, app, "host_processes", map[string]any{"server": server.Id, "pid": 42})
	saveCascadeRecord(t, app, "host_app_metrics_raw", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	saveCascadeRecord(t, app, "server_connectivity_raw", map[string]any{"server": server.Id, "timestamp": time.Now().UTC()})
	instance := saveCascadeRecord(t, app, "proxy_instances", map[string]any{"server": server.Id, "kind": "traefik", "source": "systemd"})
	saveCascadeRecord(t, app, "proxy_routes", map[string]any{"instance": instance.Id, "server": server.Id})
	saveCascadeRecord(t, app, "health_checks", map[string]any{"server": server.Id, "name": "health"})
	saveCascadeRecord(t, app, "terminal_sessions", map[string]any{"server": server.Id, "container": container.Id})

	policy := saveCascadeRecord(t, app, "backup_policies", map[string]any{"server": server.Id, "target_type": "host_app"})
	saveCascadeRecord(t, app, "backup_records", map[string]any{"server": server.Id, "policy": policy.Id, "status": "success"})

	hostAlert := saveCascadeRecord(t, app, "alert_rules", map[string]any{
		"name": "app-cpu", "metric": "cpu_percent", "operator": "gt",
		"threshold": 90, "target_type": "host_app", "target_id": hostApp.Id,
	})
	log := saveCascadeRecord(t, app, "notification_logs", map[string]any{"channel": channel.Id, "alert_rule": hostAlert.Id, "status": "sent"})

	_, err := NewCascadeService(app, store.NewAuditStore(app), nil).ExecuteServerCascade(server.Id, "user", "127.0.0.1")
	require.NoError(t, err)

	_, err = app.FindRecordById(constants.CollServers, server.Id)
	require.Error(t, err)

	for _, collection := range []string{
		constants.CollContainers,
		constants.CollHostApps,
		constants.CollHostProcesses,
		constants.CollHostAppMetricsRaw,
		constants.CollServerConnectivityRaw,
		constants.CollProxyInstances,
		constants.CollProxyRoutes,
		constants.CollHealthChecks,
		constants.CollBackupPolicies,
		constants.CollBackupRecords,
		constants.CollTerminalSessions,
		constants.CollContainerMetricsRaw,
		constants.CollServerMetricsRaw,
	} {
		count, countErr := app.CountRecords(collection)
		require.NoError(t, countErr)
		require.Zero(t, count, collection)
	}

	_, err = app.FindRecordById(constants.CollAlertRules, hostAlert.Id)
	require.Error(t, err)
	_, err = app.FindRecordById(constants.CollNotificationLogs, log.Id)
	require.Error(t, err)

	markers, err := app.FindRecordsByFilter(constants.CollDeletedServers, "server_id = {:sid}", "", 1, 0, map[string]any{"sid": server.Id})
	require.NoError(t, err)
	require.Len(t, markers, 1)
	require.Equal(t, "srv-a", markers[0].GetString("hostname"))
}

func TestContainerCascadeRemovesNotificationLogsWithoutAlerts(t *testing.T) {
	app, server, channel := newCascadeFixture(t)
	container := seedContainer(t, app, server, "web")

	alert := saveCascadeRecord(t, app, "alert_rules", map[string]any{
		"name": "container-cpu", "metric": "cpu_percent", "operator": "gt",
		"threshold": 90, "target_type": "container", "target_id": container.Id,
	})
	log := saveCascadeRecord(t, app, "notification_logs", map[string]any{
		"channel": channel.Id, "alert_rule": alert.Id, "status": "sent",
	})

	svc := NewCascadeService(app, store.NewAuditStore(app), nil)
	_, err := svc.ExecuteContainerCascade(
		context.Background(),
		container.Id,
		server.Id,
		ContainerCascadeOptions{RemoveNotificationLogs: true},
		"user",
		"127.0.0.1",
	)
	require.NoError(t, err)

	_, err = app.FindRecordById(constants.CollAlertRules, alert.Id)
	require.NoError(t, err)
	_, err = app.FindRecordById(constants.CollNotificationLogs, log.Id)
	require.Error(t, err)
}

func TestContainerCascadeUsesAlertRuleForNotificationLogs(t *testing.T) {
	app, server, channel := newCascadeFixture(t)
	container := seedContainer(t, app, server, "web")

	alert := saveCascadeRecord(t, app, "alert_rules", map[string]any{
		"name": "container-cpu", "metric": "cpu_percent", "operator": "gt",
		"threshold": 90, "target_type": "container", "target_id": container.Id,
	})
	log := saveCascadeRecord(t, app, "notification_logs", map[string]any{
		"channel": channel.Id, "alert_rule": alert.Id, "status": "sent",
	})

	svc := NewCascadeService(app, store.NewAuditStore(app), nil)
	preview, err := svc.PreviewContainerRemove(container.Id)
	require.NoError(t, err)
	require.Equal(t, int64(1), preview.Impact.NotificationLogs.Deletable)

	_, err = svc.ExecuteContainerCascade(
		context.Background(),
		container.Id,
		server.Id,
		ContainerCascadeOptions{RemoveAlerts: true},
		"user",
		"127.0.0.1",
	)
	require.NoError(t, err)

	_, err = app.FindRecordById(constants.CollAlertRules, alert.Id)
	require.Error(t, err)
	_, err = app.FindRecordById(constants.CollNotificationLogs, log.Id)
	require.Error(t, err)
}
