package events

import "time"

// EventType identifies the kind of system event.
type EventType string

const (
	// Container events.
	ContainerCreated    EventType = "container.created"
	ContainerStarted    EventType = "container.started"
	ContainerStopped    EventType = "container.stopped"
	ContainerCrashed    EventType = "container.crashed"
	ContainerRemoved    EventType = "container.removed"
	ContainerRestarting EventType = "container.restarting"

	// Server events.
	ServerOnline   EventType = "server.online"
	ServerOffline  EventType = "server.offline"
	ServerEnrolled EventType = "server.enrolled"
	ServerRemoved  EventType = "server.removed"

	ServerHostInventory EventType = "server.host_inventory"

	HostAppAction          EventType = "host_app.action"
	HostAppHealthDegraded  EventType = "host_app.health.degraded"
	HostAppHealthRecovered EventType = "host_app.health.recovered"

	ServerConnectivityDegraded  EventType = "server.connectivity.degraded"
	ServerConnectivityRecovered EventType = "server.connectivity.recovered"

	// Compose events.
	ComposeDeployed EventType = "compose.deployed"
	ComposeStopped  EventType = "compose.stopped"
	ComposeFailed   EventType = "compose.failed"

	// System events.
	BackupCompleted EventType = "backup.completed"
	BackupFailed    EventType = "backup.failed"
	BackupRestored  EventType = "backup.restored"

	// Image events.
	ImagePulled          EventType = "image.pulled"
	ImageRemoved         EventType = "image.removed"
	ImageUpdateAvailable EventType = "image.update.available"
	ImagePruned          EventType = "image.pruned"
	ImagePruneFailed     EventType = "image.prune.failed"
	VolumeRemoved        EventType = "volume.removed"
	VolumeRemoveFailed   EventType = "volume.remove.failed"

	// Update events.
	ContainerUpdateCompleted  EventType = "container.update.completed"
	ContainerUpdateFailed     EventType = "container.update.failed"
	ContainerUpdateRolledback EventType = "container.update.rolledback"

	// Health events.
	HealthDegraded  EventType = "container.health.degraded"
	HealthRecovered EventType = "container.health.recovered"
	HealthRestart   EventType = "container.health.restart"
	HealthGaveUp    EventType = "container.health.gave_up"

	// Batch events.
	BatchStarted   EventType = "batch.started"
	BatchCompleted EventType = "batch.completed"
	BatchFailed    EventType = "batch.failed"

	// Drift events.
	ContainerStateDrift EventType = "container.state.drift"

	// Compose events (import).
	ComposeImported EventType = "compose.imported"

	// System self-update events.
	SystemUpdateAvailable EventType = "system.update.available"
	SystemUpdateStarted   EventType = "system.update.started"
	SystemUpdateCompleted EventType = "system.update.completed"
	SystemUpdateFailed    EventType = "system.update.failed"
)

// Severity indicates the importance level of an event.
type Severity string

const (
	SeverityInfo     Severity = "info"
	SeverityWarning  Severity = "warning"
	SeverityCritical Severity = "critical"
)

// Event represents a system event published through the EventBus.
type Event struct {
	Type          EventType      `json:"type"`
	Severity      Severity       `json:"severity"`
	ServerID      string         `json:"server_id,omitempty"`
	ServerName    string         `json:"server_name,omitempty"`
	ContainerID   string         `json:"container_id,omitempty"`
	ContainerName string         `json:"container_name,omitempty"`
	Details       map[string]any `json:"details,omitempty"`
	Timestamp     time.Time      `json:"timestamp"`
}

// SeverityFor returns the default severity for a given event type.
func SeverityFor(t EventType) Severity {
	switch t {
	case ContainerCrashed, ServerOffline, ComposeFailed, BackupFailed, ContainerUpdateFailed, HealthGaveUp, BatchFailed, SystemUpdateFailed:
		return SeverityCritical
	case ContainerStopped, ContainerRestarting, ComposeStopped, ServerRemoved, ContainerUpdateRolledback, HealthDegraded, HealthRestart, BatchStarted, ContainerStateDrift,
		HostAppAction, HostAppHealthDegraded, ServerConnectivityDegraded, ImagePruneFailed, VolumeRemoveFailed:
		return SeverityWarning
	default:
		return SeverityInfo
	}
}
