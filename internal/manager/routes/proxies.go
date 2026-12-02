package routes

import (
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

var validProxyKinds = map[string]bool{
	"traefik": true,
	"nginx":   true,
	"caddy":   true,
	"haproxy": true,
	"envoy":   true,
}

func RegisterProxyRoutes(se *core.ServeEvent, app core.App, rbac *middleware.RBAC) {
	se.Router.GET("/api/dk/proxies/instances", func(e *core.RequestEvent) error {
		return listProxyRecords(e, app, constants.CollProxyInstances)
	}).BindFunc(rbac.RequireCapability(constants.CapProxiesView))

	se.Router.GET("/api/dk/proxies/routes", func(e *core.RequestEvent) error {
		return listProxyRecords(e, app, constants.CollProxyRoutes)
	}).BindFunc(rbac.RequireCapability(constants.CapProxiesView))
}

func proxyRouteInstanceFilter(instanceIDs []string) (string, map[string]any) {
	clauses := make([]string, 0, len(instanceIDs))
	params := make(map[string]any, len(instanceIDs))
	for index, instanceID := range instanceIDs {
		key := fmt.Sprintf("instance%d", index)
		clauses = append(clauses, fmt.Sprintf("instance = {:%s}", key))
		params[key] = instanceID
	}
	return "(" + strings.Join(clauses, " || ") + ")", params
}

func listProxyRecords(e *core.RequestEvent, app core.App, collection string) error {
	query := e.Request.URL.Query()

	page, _ := strconv.Atoi(query.Get("page"))
	if page < 1 {
		page = 1
	}
	perPage, _ := strconv.Atoi(query.Get("perPage"))
	if perPage < 1 || perPage > 100 {
		perPage = 50
	}

	kind := query.Get("kind")
	if kind != "" && !validProxyKinds[kind] {
		return e.JSON(http.StatusBadRequest, map[string]string{"error": "invalid proxy kind"})
	}

	server := query.Get("server")
	var filters []string
	params := map[string]any{}
	if server != "" {
		filters = append(filters, "server = {:server}")
		params["server"] = server
	}
	if kind != "" {
		if collection == constants.CollProxyInstances {
			filters = append(filters, "kind = {:kind}")
			params["kind"] = kind
		} else {
			instanceFilter := "kind = {:kind}"
			instanceParams := map[string]any{"kind": kind}
			if server != "" {
				instanceFilter += " && server = {:server}"
				instanceParams["server"] = server
			}
			instances, err := app.FindRecordsByFilter(constants.CollProxyInstances, instanceFilter, "", 500, 0, instanceParams)
			if err != nil {
				return e.JSON(http.StatusInternalServerError, map[string]string{"error": err.Error()})
			}
			if len(instances) == 0 {
				return e.JSON(http.StatusOK, map[string]any{
					"items":      []any{},
					"page":       page,
					"perPage":    perPage,
					"totalItems": 0,
					"totalPages": 0,
				})
			}
			instanceIDs := make([]string, 0, len(instances))
			for _, instance := range instances {
				instanceIDs = append(instanceIDs, instance.Id)
			}
			filter, filterParams := proxyRouteInstanceFilter(instanceIDs)
			filters = append(filters, filter)
			for key, value := range filterParams {
				params[key] = value
			}
		}
	}
	if search := strings.TrimSpace(query.Get("search")); search != "" {
		if collection == constants.CollProxyInstances {
			filters = append(filters, "(app ~ {:search} || kind ~ {:search})")
		} else {
			filters = append(filters, "(name ~ {:search} || provider ~ {:search} || hosts ~ {:search})")
		}
		params["search"] = search
	}

	sort := "-last_seen"
	if collection == constants.CollProxyRoutes {
		sort = "-created"
	}

	filter := strings.Join(filters, " && ")
	if filter == "" {
		filter = "1=1"
	}
	start := (page - 1) * perPage

	var records []*core.Record
	var owners map[string]*core.Record
	err := app.RunInTransaction(func(txApp core.App) error {
		found, err := txApp.FindRecordsByFilter(collection, filter, sort, perPage, start, params)
		if err != nil {
			return fmt.Errorf("find %s: %w", collection, err)
		}
		records = found
		if collection != constants.CollProxyRoutes {
			return nil
		}
		owners, err = proxyRouteOwners(txApp, found)
		return err
	})
	if err != nil {
		return e.JSON(http.StatusInternalServerError, map[string]string{"error": err.Error()})
	}

	allRecords, err := app.FindRecordsByFilter(collection, filter, "", 0, 0, params)
	if err != nil {
		return e.JSON(http.StatusInternalServerError, map[string]string{"error": err.Error()})
	}
	totalItems := len(allRecords)

	totalPages := (totalItems + perPage - 1) / perPage

	items := make([]any, 0, len(records))
	for _, record := range records {
		item := record.PublicExport()
		if collection == constants.CollProxyInstances {
			count, err := app.CountRecords(constants.CollProxyRoutes, dbx.NewExp("instance = {:instance}", dbx.Params{"instance": record.Id}))
			if err != nil {
				return e.JSON(http.StatusInternalServerError, map[string]string{"error": err.Error()})
			}
			item["routes_count"] = count
			item["app_state"] = proxyInstanceAppState(app, record)
		}
		if collection == constants.CollProxyRoutes {
			var kind, source, appName string
			if owner := owners[record.GetString("instance")]; owner != nil {
				kind, source, appName = owner.GetString("kind"), owner.GetString("source"), owner.GetString("app")
			}
			item["instance_kind"] = kind
			item["instance_source"] = source
			item["instance_app"] = appName
		}
		items = append(items, item)
	}

	return e.JSON(http.StatusOK, map[string]any{
		"items":      items,
		"page":       page,
		"perPage":    perPage,
		"totalItems": totalItems,
		"totalPages": totalPages,
	})
}

func proxyRouteOwners(app core.App, routes []*core.Record) (map[string]*core.Record, error) {
	ids := make([]string, 0, len(routes))
	for _, route := range routes {
		ids = append(ids, route.GetString("instance"))
	}
	instances, err := app.FindRecordsByIds(constants.CollProxyInstances, ids)
	if err != nil {
		return nil, fmt.Errorf("find proxy route instances: %w", err)
	}
	owners := make(map[string]*core.Record, len(instances))
	for _, instance := range instances {
		owners[instance.Id] = instance
	}
	return owners, nil
}

const (
	proxyAppStateRunning = "running"
	proxyAppStateStopped = "stopped"
	proxyAppStateUnknown = "unknown"
)

func proxyInstanceAppState(app core.App, instance *core.Record) string {
	serverID := instance.GetString("server")
	appName := instance.GetString("app")

	switch instance.GetString("source") {
	case "docker":
		return proxyContainerAppState(app, serverID, appName, instance.GetString("kind"))
	case "systemd", "process":
		return proxyHostAppState(app, serverID, instance.GetString("source"), appName)
	default:
		return proxyAppStateUnknown
	}
}

func proxyHostAppState(app core.App, serverID, source, appName string) string {
	record, err := app.FindFirstRecordByFilter(
		constants.CollHostApps,
		"server = {:server} && source = {:source} && name = {:name}",
		dbx.Params{"server": serverID, "source": source, "name": appName},
	)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			slog.Warn("proxy app state: host app lookup failed", "server", serverID, "app", appName, "error", err)
		}
		return proxyAppStateUnknown
	}

	switch record.GetString("status") {
	case "running":
		return proxyAppStateRunning
	case "stopped", "failed":
		return proxyAppStateStopped
	default:
		return proxyAppStateUnknown
	}
}

func proxyContainerAppState(app core.App, serverID, appName, kind string) string {
	record, err := app.FindFirstRecordByFilter(
		constants.CollContainers,
		"server = {:server} && (name = {:name} || name = {:slashed})",
		dbx.Params{"server": serverID, "name": appName, "slashed": "/" + appName},
	)
	if err == nil {
		return proxyContainerStatusState(record.GetString("status"))
	}
	if !errors.Is(err, sql.ErrNoRows) {
		slog.Warn("proxy app state: container lookup failed", "server", serverID, "app", appName, "error", err)
		return proxyAppStateUnknown
	}
	if kind != "traefik" {
		return proxyAppStateUnknown
	}

	candidates, err := app.FindRecordsByFilter(
		constants.CollContainers,
		"server = {:server} && image ~ {:image}",
		"",
		2,
		0,
		dbx.Params{"server": serverID, "image": "traefik"},
	)
	if err != nil {
		slog.Warn("proxy app state: traefik image lookup failed", "server", serverID, "error", err)
		return proxyAppStateUnknown
	}
	if len(candidates) != 1 {
		return proxyAppStateUnknown
	}
	return proxyContainerStatusState(candidates[0].GetString("status"))
}

func proxyContainerStatusState(status string) string {
	switch status {
	case "running":
		return proxyAppStateRunning
	case "exited", "dead", "created", "stopped":
		return proxyAppStateStopped
	default:
		return proxyAppStateUnknown
	}
}
