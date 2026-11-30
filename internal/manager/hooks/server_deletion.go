package hooks

import (
	"log/slog"
	"time"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func RegisterServerDeleteMarker(app core.App) {
	app.OnRecordAfterDeleteSuccess().BindFunc(func(e *core.RecordEvent) error {
		if e.Record.Collection().Name == constants.CollServers {
			recordDeletedServer(e.App, e.Record)
		}
		return e.Next()
	})
}

func recordDeletedServer(app core.App, server *core.Record) {
	hostname := server.GetString("hostname")
	if hostname == "" {
		return
	}

	live, err := app.FindRecordsByFilter(
		constants.CollServers,
		"hostname = {:hostname}",
		"", 1, 0,
		map[string]any{"hostname": hostname},
	)
	if err != nil {
		slog.Error("deleted server: duplicate check failed", "hostname", hostname, "error", err)
		return
	}
	if len(live) > 0 {
		slog.Warn("deleted server: another live server uses the hostname", "hostname", hostname)
		return
	}

	records, err := app.FindRecordsByFilter(
		constants.CollDeletedServers,
		"hostname = {:hostname}",
		"", 1, 0,
		map[string]any{"hostname": hostname},
	)
	if err != nil {
		slog.Error("deleted server: marker lookup failed", "hostname", hostname, "error", err)
		return
	}

	var marker *core.Record
	if len(records) > 0 {
		marker = records[0]
	} else {
		col, colErr := app.FindCachedCollectionByNameOrId(constants.CollDeletedServers)
		if colErr != nil {
			slog.Error("deleted server: collection not found", "hostname", hostname, "error", colErr)
			return
		}
		marker = core.NewRecord(col)
		marker.Set("hostname", hostname)
	}

	marker.Set("server_id", server.Id)
	marker.Set("deleted_at", time.Now().UTC())
	if err := app.Save(marker); err != nil {
		slog.Error("deleted server: marker save failed", "hostname", hostname, "server_id", server.Id, "error", err)
	}
}
