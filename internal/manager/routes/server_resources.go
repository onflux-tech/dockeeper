package routes

import (
	"net/http"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/middleware"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

const diskWindow = 60 * time.Minute

func RegisterServerResourceRoutes(se *core.ServeEvent, app core.App, rbac *middleware.RBAC) {
	se.Router.GET("/api/dk/servers/{id}/containers", func(e *core.RequestEvent) error {
		return withServer(e, app, handleServerContainers)
	}).BindFunc(rbac.RequireCapability(constants.CapContainersView))

	se.Router.GET("/api/dk/servers/{id}/inventory", func(e *core.RequestEvent) error {
		return withServer(e, app, handleServerInventory)
	}).BindFunc(rbac.RequireCapability(constants.CapHostAppsView))

	se.Router.GET("/api/dk/servers/{id}/disk", func(e *core.RequestEvent) error {
		return withServer(e, app, handleServerDisk)
	}).BindFunc(rbac.RequireCapability(constants.CapServersView))
}

func withServer(e *core.RequestEvent, app core.App, handler func(*core.RequestEvent, core.App, string) error) error {
	serverID := e.Request.PathValue("id")
	if _, err := app.FindRecordById(constants.CollServers, serverID); err != nil {
		return e.JSON(http.StatusNotFound, map[string]string{"error": "server not found"})
	}
	return handler(e, app, serverID)
}

func serverRecords(app core.App, collection, serverID, sort string) ([]*core.Record, error) {
	return app.FindRecordsByFilter(collection, "server = {:sid}", sort, 0, 0, dbx.Params{"sid": serverID})
}

type serverContainer struct {
	ID             string `json:"id"`
	Server         string `json:"server"`
	ContainerID    string `json:"container_id"`
	Name           string `json:"name"`
	Image          string `json:"image"`
	Status         string `json:"status"`
	Ports          any    `json:"ports"`
	Volumes        any    `json:"volumes"`
	Networks       any    `json:"networks"`
	ComposeProject string `json:"compose_project"`
	ComposeService string `json:"compose_service"`
}

func handleServerContainers(e *core.RequestEvent, app core.App, serverID string) error {
	records, err := serverRecords(app, constants.CollContainers, serverID, "name")
	if err != nil {
		return e.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to list containers"})
	}

	items := make([]serverContainer, 0, len(records))
	for _, r := range records {
		items = append(items, serverContainer{
			ID:             r.Id,
			Server:         r.GetString("server"),
			ContainerID:    r.GetString("container_id"),
			Name:           r.GetString("name"),
			Image:          r.GetString("image"),
			Status:         r.GetString("status"),
			Ports:          r.Get("ports"),
			Volumes:        r.Get("volumes"),
			Networks:       r.Get("networks"),
			ComposeProject: r.GetString("compose_project"),
			ComposeService: r.GetString("compose_service"),
		})
	}
	return e.JSON(http.StatusOK, map[string]any{"items": items})
}

func handleServerInventory(e *core.RequestEvent, app core.App, serverID string) error {
	apps, err := serverRecords(app, constants.CollHostApps, serverID, "name")
	if err != nil {
		return e.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to list host apps"})
	}
	processes, err := serverRecords(app, constants.CollHostProcesses, serverID, "-cpu_percent")
	if err != nil {
		return e.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to list host processes"})
	}
	return e.JSON(http.StatusOK, map[string]any{"apps": publicRecords(apps), "processes": publicRecords(processes)})
}

func publicRecords(records []*core.Record) []map[string]any {
	out := make([]map[string]any, 0, len(records))
	for _, r := range records {
		out = append(out, r.PublicExport())
	}
	return out
}

func handleServerDisk(e *core.RequestEvent, app core.App, serverID string) error {
	since := time.Now().UTC().Add(-diskWindow).Format("2006-01-02 15:04:05.000Z")
	records, err := app.FindRecordsByFilter(
		constants.CollServerMetricsRaw,
		"server = {:sid} && timestamp >= {:since}",
		"timestamp",
		0, 0,
		dbx.Params{"sid": serverID, "since": since},
	)
	if err != nil {
		return e.JSON(http.StatusInternalServerError, map[string]string{"error": "failed to read disk metrics"})
	}

	partitions := []map[string]any{}
	sampledAt := ""
	samples := make([]services.DiskSample, 0, len(records))
	for _, r := range records {
		at := r.GetDateTime("timestamp").Time()
		samples = append(samples, services.DiskSample{
			At:         at,
			ReadBytes:  r.GetFloat("disk_io_read"),
			WriteBytes: r.GetFloat("disk_io_write"),
		})
		var current []map[string]any
		if err := r.UnmarshalJSONField("partitions", &current); err == nil && len(current) > 0 {
			partitions = current
			sampledAt = at.UTC().Format(time.RFC3339)
		}
	}

	return e.JSON(http.StatusOK, map[string]any{
		"partitions": partitions,
		"sampled_at": sampledAt,
		"io":         services.DiskRates(samples),
	})
}
