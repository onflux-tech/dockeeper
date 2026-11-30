package grpc

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/onflux-tech/dockeeper/internal/manager/hooks"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

func newEnrollmentTestApp(t *testing.T) (*tests.TestApp, *core.Collection) {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	settings := core.NewBaseCollection("settings")
	settings.Fields.Add(
		&core.TextField{Name: "key"},
		&core.TextField{Name: "value"},
	)
	require.NoError(t, app.Save(settings))

	deletedServers := core.NewBaseCollection("deleted_servers")
	deletedServers.Fields.Add(
		&core.TextField{Name: "server_id"},
		&core.TextField{Name: "hostname"},
		&core.DateField{Name: "deleted_at"},
	)
	require.NoError(t, app.Save(deletedServers))

	col := core.NewBaseCollection("servers")
	col.Fields.Add(
		&core.TextField{Name: "name"},
		&core.TextField{Name: "hostname"},
		&core.TextField{Name: "view_scope"},
		&core.TextField{Name: "ip_address"},
		&core.TextField{Name: "os"},
		&core.TextField{Name: "arch"},
		&core.TextField{Name: "docker_version"},
		&core.TextField{Name: "agent_version"},
		&core.TextField{Name: "agent_runtime"},
		&core.SelectField{
			Name:      "orchestrator",
			Values:    []string{"docker", "podman", "kubernetes", "none"},
			MaxSelect: 1,
		},
		&core.TextField{Name: "status"},
		&core.TextField{Name: "enrollment_token"},
		&core.TextField{Name: "cpu_model"},
		&core.NumberField{Name: "cpu_cores"},
		&core.NumberField{Name: "mem_total"},
		&core.DateField{Name: "last_seen"},
		&core.DateField{Name: "enrolled_at"},
		&core.DateField{Name: "cert_expires_at"},
	)
	require.NoError(t, app.Save(col))

	hooks.RegisterServerDeleteMarker(app)

	return app, col
}

func TestServerForEnrollmentReusesHostname(t *testing.T) {
	app, col := newEnrollmentTestApp(t)

	existing := core.NewRecord(col)
	existing.Set("name", "host-a")
	existing.Set("hostname", "host-a")
	existing.Set("last_seen", time.Now().UTC().Add(-time.Hour))
	require.NoError(t, app.Save(existing))

	h := &EnrollmentHandler{app: app}

	server, err := h.serverForEnrollment(&agentpb.ServerInfo{Hostname: "host-a"})
	require.NoError(t, err)
	require.Equal(t, existing.Id, server.Id)
}

func TestServerForEnrollmentCreatesNewForUnknownHostname(t *testing.T) {
	app, col := newEnrollmentTestApp(t)

	existing := core.NewRecord(col)
	existing.Set("name", "host-a")
	existing.Set("hostname", "host-a")
	require.NoError(t, app.Save(existing))

	h := &EnrollmentHandler{app: app}

	server, err := h.serverForEnrollment(&agentpb.ServerInfo{Hostname: "host-b"})
	require.NoError(t, err)
	require.NotEqual(t, existing.Id, server.Id)
	require.Equal(t, "host-b", server.GetString("name"))
}

func TestServerForEnrollmentPicksNewestDuplicate(t *testing.T) {
	app, col := newEnrollmentTestApp(t)

	older := core.NewRecord(col)
	older.Set("name", "host-a")
	older.Set("hostname", "host-a")
	older.Set("last_seen", time.Now().UTC().Add(-2*time.Hour))
	require.NoError(t, app.Save(older))

	newer := core.NewRecord(col)
	newer.Set("name", "host-a")
	newer.Set("hostname", "host-a")
	newer.Set("last_seen", time.Now().UTC().Add(-time.Minute))
	require.NoError(t, app.Save(newer))

	h := &EnrollmentHandler{app: app}

	server, err := h.serverForEnrollment(&agentpb.ServerInfo{Hostname: "host-a"})
	require.NoError(t, err)
	require.Equal(t, newer.Id, server.Id)
}

func TestDeletedServerCannotReenrollWithLegacyToken(t *testing.T) {
	app, servers := newEnrollmentTestApp(t)

	settings, err := app.FindCollectionByNameOrId("settings")
	require.NoError(t, err)
	token := core.NewRecord(settings)
	token.Set("key", "enrollment_token")
	token.Set("value", "global-token")
	require.NoError(t, app.Save(token))

	server := core.NewRecord(servers)
	server.Set("name", "host-a")
	server.Set("hostname", "host-a")
	server.Set("last_seen", time.Now().UTC())
	require.NoError(t, app.Save(server))

	cascade := services.NewCascadeService(app, store.NewAuditStore(app), nil)
	_, err = cascade.ExecuteServerCascade(server.Id, "", "127.0.0.1")
	require.NoError(t, err)

	ca, err := services.NewCertAuthority(t.TempDir(), nil)
	require.NoError(t, err)

	h := NewEnrollmentHandler(app, ca, nil)
	_, err = h.Enroll(context.Background(), &agentpb.EnrollRequest{
		Token: "global-token",
		Info:  &agentpb.ServerInfo{Hostname: "host-a"},
	})
	require.Error(t, err)
	require.Equal(t, codes.PermissionDenied, status.Code(err))

	records, err := app.FindRecordsByFilter("servers", "hostname = 'host-a'", "", 0, 0)
	require.NoError(t, err)
	require.Empty(t, records)
}

func TestDeletedServerMarkerDirectDelete(t *testing.T) {
	app, servers := newEnrollmentTestApp(t)
	settings, err := app.FindCollectionByNameOrId("settings")
	require.NoError(t, err)
	token := core.NewRecord(settings)
	token.Set("key", "enrollment_token")
	token.Set("value", "global-token")
	require.NoError(t, app.Save(token))

	server := core.NewRecord(servers)
	server.Set("name", "host-a")
	server.Set("hostname", "host-a")
	require.NoError(t, app.Save(server))
	require.NoError(t, app.Delete(server))

	ca, err := services.NewCertAuthority(t.TempDir(), nil)
	require.NoError(t, err)

	h := NewEnrollmentHandler(app, ca, nil)
	_, err = h.Enroll(context.Background(), &agentpb.EnrollRequest{
		Token: "global-token",
		Info:  &agentpb.ServerInfo{Hostname: "host-a"},
	})
	require.Error(t, err)
	require.Equal(t, codes.PermissionDenied, status.Code(err))
}

func TestPerServerTokenBypassesDeletedMarker(t *testing.T) {
	app, servers := newEnrollmentTestApp(t)

	pending := core.NewRecord(servers)
	pending.Set("name", "host-a")
	pending.Set("status", "pending")
	pending.Set("enrollment_token", "per-server")
	require.NoError(t, app.Save(pending))

	deleted, err := app.FindCollectionByNameOrId("deleted_servers")
	require.NoError(t, err)
	marker := core.NewRecord(deleted)
	marker.Set("server_id", "old-id")
	marker.Set("hostname", "host-a")
	marker.Set("deleted_at", time.Now().UTC())
	require.NoError(t, app.Save(marker))

	ca, err := services.NewCertAuthority(t.TempDir(), nil)
	require.NoError(t, err)

	h := NewEnrollmentHandler(app, ca, nil)
	resp, err := h.Enroll(context.Background(), &agentpb.EnrollRequest{
		Token: "per-server",
		Info:  &agentpb.ServerInfo{Hostname: "host-a"},
	})
	require.NoError(t, err)
	require.Equal(t, pending.Id, resp.GetServerId())

	enrolled, err := app.FindRecordById("servers", pending.Id)
	require.NoError(t, err)
	require.NotEmpty(t, enrolled.GetString("cert_expires_at"))

	markers, err := app.FindRecordsByFilter("deleted_servers", "hostname = 'host-a'", "", 0, 0)
	require.NoError(t, err)
	require.Empty(t, markers)
}

func TestPerServerTokenKeepsMarkerWhenCertFails(t *testing.T) {
	app, servers := newEnrollmentTestApp(t)

	pending := core.NewRecord(servers)
	pending.Set("name", "host-a")
	pending.Set("status", "pending")
	pending.Set("enrollment_token", "per-server")
	require.NoError(t, app.Save(pending))

	deleted, err := app.FindCollectionByNameOrId("deleted_servers")
	require.NoError(t, err)
	marker := core.NewRecord(deleted)
	marker.Set("server_id", "old-id")
	marker.Set("hostname", "host-a")
	marker.Set("deleted_at", time.Now().UTC())
	require.NoError(t, app.Save(marker))

	h := NewEnrollmentHandler(app, nil, nil)
	h.signAgentCert = func(string) ([]byte, []byte, time.Time, error) {
		return nil, nil, time.Time{}, errors.New("sign failed")
	}

	_, err = h.Enroll(context.Background(), &agentpb.EnrollRequest{
		Token: "per-server",
		Info:  &agentpb.ServerInfo{Hostname: "host-a"},
	})
	require.Error(t, err)

	markers, err := app.FindRecordsByFilter("deleted_servers", "hostname = 'host-a'", "", 0, 0)
	require.NoError(t, err)
	require.Len(t, markers, 1)
}

func TestPerServerTokenKeepsMarkerWhenCertSaveFails(t *testing.T) {
	app, servers := newEnrollmentTestApp(t)

	pending := core.NewRecord(servers)
	pending.Set("name", "host-a")
	pending.Set("status", "pending")
	pending.Set("enrollment_token", "per-server")
	require.NoError(t, app.Save(pending))

	deleted, err := app.FindCollectionByNameOrId("deleted_servers")
	require.NoError(t, err)
	marker := core.NewRecord(deleted)
	marker.Set("server_id", "old-id")
	marker.Set("hostname", "host-a")
	marker.Set("deleted_at", time.Now().UTC())
	require.NoError(t, app.Save(marker))

	updates := 0
	app.OnRecordUpdate("servers").BindFunc(func(e *core.RecordEvent) error {
		updates++
		if updates == 2 {
			return errors.New("save failed")
		}
		return e.Next()
	})

	ca, err := services.NewCertAuthority(t.TempDir(), nil)
	require.NoError(t, err)

	h := NewEnrollmentHandler(app, ca, nil)
	_, err = h.Enroll(context.Background(), &agentpb.EnrollRequest{
		Token: "per-server",
		Info:  &agentpb.ServerInfo{Hostname: "host-a"},
	})
	require.NoError(t, err)

	markers, err := app.FindRecordsByFilter("deleted_servers", "hostname = 'host-a'", "", 0, 0)
	require.NoError(t, err)
	require.Len(t, markers, 1)
}
