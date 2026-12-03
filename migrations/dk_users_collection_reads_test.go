package migrations

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
	"github.com/stretchr/testify/require"
)

type dkUserRead struct {
	collection  string
	view        string
	manage      string
	otherDomain string
}

var expectedDKUserReads = []dkUserRead{
	{"containers", "containers.view", "containers.manage", "servers.view"},
	{"container_metrics_raw", "containers.view", "containers.manage", "servers.view"},
	{"container_metrics_hourly", "containers.view", "containers.manage", "servers.view"},
	{"container_metrics_daily", "containers.view", "containers.manage", "servers.view"},
	{"server_metrics_raw", "servers.view", "servers.manage", "backups.view"},
	{"server_metrics_hourly", "servers.view", "servers.manage", "backups.view"},
	{"server_metrics_daily", "servers.view", "servers.manage", "backups.view"},
	{"host_apps", "host.apps.view", "host.apps.manage", "backups.view"},
	{"host_processes", "host.apps.view", "host.apps.manage", "backups.view"},
	{"host_app_metrics_raw", "host.apps.view", "host.apps.manage", "backups.view"},
	{"backup_policies", "backups.view", "backups.manage", "containers.view"},
	{"backup_records", "backups.view", "backups.manage", "containers.view"},
}

const enrollmentSecret = "enroll-secret-4f2a"

func expectedReadRule(view, manage string) string {
	return fmt.Sprintf(`@request.auth.collectionName = "dk_users" && @request.auth.enabled = true && @collection.group_members.user ?= @request.auth.id && (@collection.group_members.group.capabilities ?~ '"%s"' || @collection.group_members.group.capabilities ?~ '"%s"')`, view, manage)
}

type dkReadFixture struct {
	app     *tests.TestApp
	mux     http.Handler
	records map[string]*core.Record
	actors  int
}

func newDKReadFixture(t *testing.T) *dkReadFixture {
	t.Helper()

	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	router, err := apis.NewRouter(app)
	require.NoError(t, err)
	mux, err := router.BuildMux()
	require.NoError(t, err)

	f := &dkReadFixture{app: app, mux: mux, records: map[string]*core.Record{}}
	server := f.save(t, "servers", map[string]any{"name": "edge", "hostname": "edge.internal", "status": "online", "enrollment_token": enrollmentSecret})
	container := f.save(t, "containers", map[string]any{"server": server.Id, "container_id": "abc123def456", "name": "web", "image": "nginx:1.27", "status": "running"})
	now := time.Now().UTC()
	f.records["containers"] = container
	for _, name := range []string{"container_metrics_raw", "container_metrics_hourly", "container_metrics_daily"} {
		f.records[name] = f.save(t, name, map[string]any{"container": container.Id, "server": server.Id, "timestamp": now})
	}
	for _, name := range []string{"server_metrics_raw", "server_metrics_hourly", "server_metrics_daily"} {
		f.records[name] = f.save(t, name, map[string]any{"server": server.Id, "timestamp": now})
	}
	f.records["host_apps"] = f.save(t, "host_apps", map[string]any{"server": server.Id, "source": "systemd", "name": "nginx.service", "status": "running"})
	f.records["host_processes"] = f.save(t, "host_processes", map[string]any{"server": server.Id, "pid": 42, "name": "nginx"})
	f.records["host_app_metrics_raw"] = f.save(t, "host_app_metrics_raw", map[string]any{"server": server.Id, "timestamp": now})
	policy := f.save(t, "backup_policies", map[string]any{"server": server.Id, "target_type": "volume", "volume": "data"})
	f.records["backup_policies"] = policy
	f.records["backup_records"] = f.save(t, "backup_records", map[string]any{"server": server.Id, "policy": policy.Id, "status": "success"})
	return f
}

func (f *dkReadFixture) save(t *testing.T, collection string, data map[string]any) *core.Record {
	t.Helper()

	col, err := f.app.FindCollectionByNameOrId(collection)
	require.NoError(t, err)
	record := core.NewRecord(col)
	for key, value := range data {
		record.Set(key, value)
	}
	require.NoError(t, f.app.Save(record), collection)
	return record
}

func (f *dkReadFixture) user(t *testing.T, enabled bool, groups ...[]string) *core.Record {
	t.Helper()

	f.actors++
	email := fmt.Sprintf("actor%d@dockeeper.test", f.actors)
	user := f.save(t, "dk_users", map[string]any{"email": email, "password": "password123456", "enabled": enabled})
	for i, capabilities := range groups {
		group := f.save(t, "groups", map[string]any{"name": fmt.Sprintf("%s-%d", email, i), "capabilities": capabilities})
		f.save(t, "group_members", map[string]any{"group": group.Id, "user": user.Id})
	}
	return user
}

func (f *dkReadFixture) publicUser(t *testing.T) *core.Record {
	t.Helper()

	col, err := f.app.FindCollectionByNameOrId("users")
	require.NoError(t, err)
	record := core.NewRecord(col)
	record.Set("email", "public@dockeeper.test")
	record.Set("username", "public_dockeeper")
	record.SetPassword("password123456")
	require.NoError(t, f.app.SaveNoValidate(record))
	return record
}

func (f *dkReadFixture) superuser(t *testing.T) *core.Record {
	t.Helper()

	record, err := f.app.FindFirstRecordByFilter(core.CollectionNameSuperusers, "id != ''")
	require.NoError(t, err)
	return record
}

func (f *dkReadFixture) request(t *testing.T, who *core.Record, method, path, body string) (int, string) {
	t.Helper()

	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if who != nil {
		token, err := who.NewAuthToken()
		require.NoError(t, err)
		req.Header.Set("Authorization", token)
	}
	res := httptest.NewRecorder()
	f.mux.ServeHTTP(res, req)
	return res.Code, res.Body.String()
}

type dkReadList struct {
	TotalItems int `json:"totalItems"`
	Items      []struct {
		ID string `json:"id"`
	} `json:"items"`
}

func (f *dkReadFixture) list(t *testing.T, who *core.Record, collection, query string) (int, dkReadList, string) {
	t.Helper()

	code, body := f.request(t, who, http.MethodGet, "/api/collections/"+collection+"/records?"+query, "")
	var out dkReadList
	if code == http.StatusOK {
		require.NoError(t, json.Unmarshal([]byte(body), &out))
	}
	return code, out, body
}

func TestDKUsersCollectionReadRules(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	for _, read := range expectedDKUserReads {
		col, err := app.FindCollectionByNameOrId(read.collection)
		require.NoError(t, err)
		require.NotNil(t, col.ListRule, read.collection)
		require.NotNil(t, col.ViewRule, read.collection)
		require.Equal(t, expectedReadRule(read.view, read.manage), *col.ListRule, read.collection)
		require.Equal(t, expectedReadRule(read.view, read.manage), *col.ViewRule, read.collection)
		require.Nil(t, col.CreateRule, read.collection)
		require.Nil(t, col.UpdateRule, read.collection)
		require.Nil(t, col.DeleteRule, read.collection)
	}
}

func TestDKUsersCollectionReadOpenSet(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	expected := []string{"networks", "volumes", "server_connectivity_raw"}
	for _, read := range expectedDKUserReads {
		expected = append(expected, read.collection)
	}
	for _, name := range expected {
		_, err := app.FindCollectionByNameOrId(name)
		require.NoError(t, err, name)
	}

	collections, err := app.FindAllCollections(core.CollectionTypeBase)
	require.NoError(t, err)
	var open []string
	for _, col := range collections {
		if col.System || strings.HasPrefix(col.Name, "demo") {
			continue
		}
		if col.ListRule != nil || col.ViewRule != nil {
			open = append(open, col.Name)
		}
	}
	require.ElementsMatch(t, expected, open)
}

func TestDKUsersCollectionReadRollback(t *testing.T) {
	app, err := tests.NewTestApp()
	require.NoError(t, err)
	t.Cleanup(app.Cleanup)

	require.NoError(t, rollbackDKUsersCollectionReads(app))
	for _, read := range expectedDKUserReads {
		col, err := app.FindCollectionByNameOrId(read.collection)
		require.NoError(t, err)
		require.Nil(t, col.ListRule, read.collection)
		require.Nil(t, col.ViewRule, read.collection)
	}

	require.NoError(t, migrateDKUsersCollectionReads(app))
	require.NoError(t, migrateDKUsersCollectionReads(app))
	for _, read := range expectedDKUserReads {
		col, err := app.FindCollectionByNameOrId(read.collection)
		require.NoError(t, err)
		require.NotNil(t, col.ViewRule, read.collection)
		require.Equal(t, expectedReadRule(read.view, read.manage), *col.ViewRule, read.collection)
	}
}

func TestDKUsersCollectionReadAccess(t *testing.T) {
	f := newDKReadFixture(t)
	public := f.publicUser(t)
	super := f.superuser(t)

	for _, read := range expectedDKUserReads {
		t.Run(read.collection, func(t *testing.T) {
			record := f.records[read.collection]
			viewPath := "/api/collections/" + read.collection + "/records/" + record.Id
			viewer := f.user(t, true, []string{read.view})
			manager := f.user(t, true, []string{read.manage})

			for label, who := range map[string]*core.Record{"view": viewer, "manage": manager, "superuser": super} {
				code, list, body := f.list(t, who, read.collection, "")
				require.Equal(t, http.StatusOK, code, "%s %s", label, body)
				require.Len(t, list.Items, 1, label)
				code, body = f.request(t, who, http.MethodGet, viewPath, "")
				require.Equal(t, http.StatusOK, code, "%s %s", label, body)
			}

			denied := map[string]*core.Record{
				"disabled":    f.user(t, false, []string{read.view}),
				"otherDomain": f.user(t, true, []string{read.otherDomain}),
				"nogroup":     f.user(t, true),
				"anonymous":   nil,
				"publicUser":  public,
			}
			for label, who := range denied {
				code, list, body := f.list(t, who, read.collection, "")
				require.Contains(t, []int{http.StatusOK, http.StatusForbidden}, code, "%s %s", label, body)
				require.Empty(t, list.Items, label)
				require.Zero(t, list.TotalItems, label)
				code, body = f.request(t, who, http.MethodGet, viewPath, "")
				require.Contains(t, []int{http.StatusForbidden, http.StatusNotFound}, code, "%s %s", label, body)
			}

			before, err := f.app.FindRecordById(read.collection, record.Id)
			require.NoError(t, err)
			total, err := f.app.CountRecords(read.collection)
			require.NoError(t, err)
			for label, who := range map[string]*core.Record{"view": viewer, "manage": manager} {
				payload := fmt.Sprintf(`{"server":%q}`, before.GetString("server"))
				code, body := f.request(t, who, http.MethodPost, "/api/collections/"+read.collection+"/records", payload)
				require.GreaterOrEqual(t, code, http.StatusBadRequest, "%s create %s", label, body)
				code, body = f.request(t, who, http.MethodPatch, viewPath, payload)
				require.GreaterOrEqual(t, code, http.StatusBadRequest, "%s update %s", label, body)
				code, body = f.request(t, who, http.MethodDelete, viewPath, "")
				require.GreaterOrEqual(t, code, http.StatusBadRequest, "%s delete %s", label, body)
			}
			after, err := f.app.FindRecordById(read.collection, record.Id)
			require.NoError(t, err)
			require.Equal(t, before.PublicExport(), after.PublicExport())
			totalAfter, err := f.app.CountRecords(read.collection)
			require.NoError(t, err)
			require.Equal(t, total, totalAfter)
		})
	}
}

func TestDKUsersCollectionReadDeduplicates(t *testing.T) {
	f := newDKReadFixture(t)
	server := f.records["containers"].GetString("server")
	for _, name := range []string{"api", "db"} {
		f.save(t, "containers", map[string]any{"server": server, "container_id": name + "-0000000000", "name": name, "image": "nginx:1.27", "status": "running"})
	}
	user := f.user(t, true, []string{"containers.view"}, []string{"containers.manage"})

	code, list, body := f.list(t, user, "containers", "")
	require.Equal(t, http.StatusOK, code, body)
	require.Equal(t, 3, list.TotalItems)
	ids := map[string]bool{}
	for _, item := range list.Items {
		ids[item.ID] = true
	}
	require.Len(t, list.Items, 3)
	require.Len(t, ids, 3)
}

func TestDKUsersCollectionReadKeepsServersClosed(t *testing.T) {
	f := newDKReadFixture(t)
	user := f.user(t, true, []string{"servers.view", "containers.view", "backups.view"})

	code, body := f.request(t, user, http.MethodGet, "/api/collections/servers/records", "")
	require.Equal(t, http.StatusForbidden, code, body)

	paths := map[string][]string{
		"containers":            {"server"},
		"container_metrics_raw": {"server", "container.server"},
		"backup_records":        {"server", "policy.server"},
	}
	for collection, relations := range paths {
		for _, relation := range relations {
			field := relation + ".enrollment_token"
			code, _, body := f.list(t, user, collection, "filter="+url.QueryEscape(field+` ~ "enroll"`))
			require.Equal(t, http.StatusBadRequest, code, "%s filter %s: %s", collection, field, body)
			code, _, body = f.list(t, user, collection, "sort="+url.QueryEscape(field))
			require.Equal(t, http.StatusBadRequest, code, "%s sort %s: %s", collection, field, body)
			code, list, body := f.list(t, user, collection, "expand="+url.QueryEscape(relation))
			require.Equal(t, http.StatusOK, code, "%s expand %s: %s", collection, relation, body)
			require.Len(t, list.Items, 1, "%s expand %s", collection, relation)
			require.NotContains(t, body, enrollmentSecret, "%s expand %s", collection, relation)
		}
	}
}

func TestDKUsersCollectionReadRealtimeAccess(t *testing.T) {
	f := newDKReadFixture(t)

	for _, collection := range []string{"containers", "server_metrics_raw"} {
		var read dkUserRead
		for _, candidate := range expectedDKUserReads {
			if candidate.collection == collection {
				read = candidate
			}
		}
		col, err := f.app.FindCollectionByNameOrId(collection)
		require.NoError(t, err)
		record := f.records[collection]
		canAccess := func(who *core.Record) bool {
			ok, err := f.app.CanAccessRecord(record, &core.RequestInfo{Context: core.RequestInfoContextRealtime, Method: http.MethodGet, Auth: who}, col.ViewRule)
			require.NoError(t, err)
			return ok
		}

		allowed := f.user(t, true, []string{read.view})
		require.True(t, canAccess(allowed), collection)
		require.False(t, canAccess(f.user(t, true, []string{read.otherDomain})), collection)
		require.False(t, canAccess(f.user(t, false, []string{read.view})), collection)

		memberships, err := f.app.FindRecordsByFilter("group_members", "user = {:user}", "", 0, 0, map[string]any{"user": allowed.Id})
		require.NoError(t, err)
		require.NotEmpty(t, memberships)
		for _, membership := range memberships {
			require.NoError(t, f.app.Delete(membership))
		}
		require.False(t, canAccess(allowed), collection)
	}
}
