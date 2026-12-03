package services

import (
	"time"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

func publishServerEvent(app core.App, bus *events.Bus, eventType events.EventType, serverID string, details map[string]any) {
	if bus == nil {
		return
	}
	event := events.Event{
		Type:      eventType,
		Severity:  events.SeverityFor(eventType),
		ServerID:  serverID,
		Details:   details,
		Timestamp: time.Now().UTC(),
	}
	if server, err := app.FindRecordById(constants.CollServers, serverID); err == nil {
		event.ServerName = server.GetString("name")
		if event.ServerName == "" {
			event.ServerName = server.GetString("hostname")
		}
	}
	bus.Publish(event)
}
