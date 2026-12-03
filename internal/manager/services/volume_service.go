package services

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"github.com/pocketbase/pocketbase/core"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/events"
	"github.com/onflux-tech/dockeeper/internal/manager/store"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

var ErrVolumeExists = errors.New("volume already exists")

// VolumeService handles volume operations by resolving the target server
// and dispatching commands to the agent via the reverse tunnel command channel.
type VolumeService struct {
	app      core.App
	audit    *store.AuditStore
	registry *channel.Registry
	bus      *events.Bus
}

// NewVolumeService creates a VolumeService.
func NewVolumeService(app core.App, audit *store.AuditStore, registry *channel.Registry, bus *events.Bus) *VolumeService {
	return &VolumeService{app: app, audit: audit, registry: registry, bus: bus}
}

// VolumeInfo holds the resolved volume information needed for agent operations.
type VolumeInfo struct {
	Name     string
	ServerID string
	InUse    bool
}

// ResolveVolume looks up a volume PocketBase record and returns agent info.
func (s *VolumeService) ResolveVolume(volumeRecordID string) (*VolumeInfo, error) {
	vol, err := s.app.FindRecordById(constants.CollVolumes, volumeRecordID)
	if err != nil {
		return nil, fmt.Errorf("volume not found")
	}

	serverID := vol.GetString("server")
	server, err := s.app.FindRecordById(constants.CollServers, serverID)
	if err != nil {
		return nil, ErrServerNotFound
	}

	if server.GetString("status") != "online" {
		return nil, ErrServerOffline
	}

	return &VolumeInfo{
		Name:     vol.GetString("name"),
		ServerID: serverID,
		InUse:    vol.GetBool("in_use"),
	}, nil
}

// CreateVolume creates a volume on an agent via the reverse tunnel command channel.
func (s *VolumeService) CreateVolume(
	ctx context.Context, serverID, name, driver string, driverOpts map[string]string, userID, ip string,
) (*agentpb.CreateVolumeResponse, error) {
	serverID, err := s.resolveServer(serverID)
	if err != nil {
		return nil, err
	}

	ch, ok := s.registry.Get(serverID)
	if !ok {
		return nil, fmt.Errorf("no active channel for server %s", serverID)
	}

	cmdCtx, cancel := context.WithTimeout(ctx, commandTimeout)
	defer cancel()

	exists, err := volumeExists(cmdCtx, ch, name)
	if err != nil {
		return nil, err
	}
	if exists {
		return nil, ErrVolumeExists
	}

	result, err := ch.SendCommand(cmdCtx, &agentpb.ChannelCommand{
		RequestId: channel.NewRequestID(),
		Priority:  2, // NORMAL
		Command: &agentpb.ChannelCommand_CreateVolume{
			CreateVolume: &agentpb.CreateVolumeRequest{
				Name:       name,
				Driver:     driver,
				DriverOpts: driverOpts,
			},
		},
	})

	details := map[string]any{
		"server_id": serverID,
		"name":      name,
		"driver":    driver,
	}
	if err != nil {
		details["error"] = err.Error()
		s.audit.Log("volume.create.failed", userID, "volume", "", ip, details)
		return nil, fmt.Errorf("create volume: %w", err)
	}

	if errResult := result.GetError(); errResult != nil {
		details["error"] = errResult.GetMessage()
		s.audit.Log("volume.create.failed", userID, "volume", "", ip, details)
		return nil, fmt.Errorf("agent error: %s", errResult.GetMessage())
	}

	resp := result.GetCreateVolume()
	if resp == nil {
		return nil, fmt.Errorf("unexpected result type from agent")
	}

	if resp.GetSuccess() {
		s.upsertCreatedVolume(serverID, resp.GetName(), driver)
	}

	details["success"] = resp.GetSuccess()
	s.audit.Log("volume.create", userID, "volume", resp.GetName(), ip, details)
	return resp, nil
}

// RemoveVolume removes a volume on the agent via the reverse tunnel command channel.
func (s *VolumeService) RemoveVolume(ctx context.Context, volumeRecordID string, force bool, userID, ip string) (*agentpb.RemoveVolumeResponse, error) {
	info, err := s.ResolveVolume(volumeRecordID)
	if err != nil {
		return nil, err
	}

	ch, ok := s.registry.Get(info.ServerID)
	if !ok {
		return nil, fmt.Errorf("no active channel for server %s", info.ServerID)
	}

	cmdCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), commandTimeout)
	defer cancel()

	result, err := ch.SendCommand(cmdCtx, &agentpb.ChannelCommand{
		RequestId: channel.NewRequestID(),
		Priority:  2, // NORMAL
		Command: &agentpb.ChannelCommand_RemoveVolume{
			RemoveVolume: &agentpb.RemoveVolumeRequest{
				Name:  info.Name,
				Force: force,
			},
		},
	})

	details := map[string]any{
		"name":      info.Name,
		"server_id": info.ServerID,
		"force":     force,
	}
	if err != nil {
		details["error"] = err.Error()
		s.audit.Log("volume.remove.failed", userID, "volume", volumeRecordID, ip, details)
		return nil, fmt.Errorf("remove volume: %w", err)
	}

	if errResult := result.GetError(); errResult != nil {
		details["error"] = errResult.GetMessage()
		s.audit.Log("volume.remove.failed", userID, "volume", volumeRecordID, ip, details)
		s.publishRemoveFailure(info, errResult.GetMessage())
		return nil, fmt.Errorf("agent error: %s", errResult.GetMessage())
	}

	resp := result.GetRemoveVolume()
	if resp == nil {
		return nil, fmt.Errorf("unexpected result type from agent")
	}

	if resp.GetSuccess() {
		if rec, findErr := s.app.FindRecordById(constants.CollVolumes, volumeRecordID); findErr == nil {
			if delErr := s.app.Delete(rec); delErr != nil {
				slog.Warn("failed to delete volume record after remove", "volume_record_id", volumeRecordID, "error", delErr)
			}
		}
	}

	details["success"] = resp.GetSuccess()
	s.audit.Log("volume.remove", userID, "volume", volumeRecordID, ip, details)
	if resp.GetSuccess() {
		publishServerEvent(s.app, s.bus, events.VolumeRemoved, info.ServerID, map[string]any{"name": info.Name})
	} else {
		s.publishRemoveFailure(info, resp.GetError())
	}
	return resp, nil
}

func (s *VolumeService) publishRemoveFailure(info *VolumeInfo, message string) {
	publishServerEvent(s.app, s.bus, events.VolumeRemoveFailed, info.ServerID, map[string]any{"name": info.Name, "error": message})
}

func volumeExists(ctx context.Context, ch *channel.AgentChannel, name string) (bool, error) {
	result, err := ch.SendCommand(ctx, &agentpb.ChannelCommand{
		RequestId: channel.NewRequestID(),
		Priority:  2,
		Command: &agentpb.ChannelCommand_InspectVolume{
			InspectVolume: &agentpb.InspectVolumeRequest{Name: name},
		},
	})
	if err != nil {
		return false, fmt.Errorf("inspect volume: %w", err)
	}
	if errResult := result.GetError(); errResult != nil {
		return false, fmt.Errorf("agent error: %s", errResult.GetMessage())
	}
	resp := result.GetInspectVolume()
	if resp == nil {
		return false, fmt.Errorf("unexpected result type from agent")
	}
	if resp.GetSuccess() {
		return true, nil
	}
	if strings.Contains(strings.ToLower(resp.GetError()), "no such volume") {
		return false, nil
	}
	return false, fmt.Errorf("inspect volume: %s", resp.GetError())
}

// InspectVolume inspects a volume on the agent via the reverse tunnel command channel.
func (s *VolumeService) InspectVolume(ctx context.Context, volumeRecordID string) (*agentpb.InspectVolumeResponse, error) {
	info, err := s.ResolveVolume(volumeRecordID)
	if err != nil {
		return nil, err
	}

	ch, ok := s.registry.Get(info.ServerID)
	if !ok {
		return nil, fmt.Errorf("no active channel for server %s", info.ServerID)
	}

	cmdCtx, cancel := context.WithTimeout(ctx, commandTimeout)
	defer cancel()

	result, err := ch.SendCommand(cmdCtx, &agentpb.ChannelCommand{
		RequestId: channel.NewRequestID(),
		Priority:  3, // LOW
		Command: &agentpb.ChannelCommand_InspectVolume{
			InspectVolume: &agentpb.InspectVolumeRequest{
				Name: info.Name,
			},
		},
	})
	if err != nil {
		return nil, fmt.Errorf("inspect volume: %w", err)
	}

	if errResult := result.GetError(); errResult != nil {
		return nil, fmt.Errorf("agent error: %s", errResult.GetMessage())
	}

	resp := result.GetInspectVolume()
	if resp == nil {
		return nil, fmt.Errorf("unexpected result type from agent")
	}

	return resp, nil
}

func (s *VolumeService) resolveServer(serverID string) (string, error) {
	server, err := s.app.FindRecordById(constants.CollServers, serverID)
	if err != nil {
		return "", ErrServerNotFound
	}
	if server.GetString("status") != "online" {
		return "", ErrServerOffline
	}
	return serverID, nil
}

func (s *VolumeService) upsertCreatedVolume(serverID, name, driver string) {
	col, err := s.app.FindCachedCollectionByNameOrId(constants.CollVolumes)
	if err != nil {
		slog.Warn("failed to find volumes collection", "error", err)
		return
	}

	records, err := s.app.FindRecordsByFilter(constants.CollVolumes, "server = {:sid} && name = {:name}", "", 1, 0, map[string]any{
		"sid":  serverID,
		"name": name,
	})
	var rec *core.Record
	if err == nil && len(records) > 0 {
		rec = records[0]
	} else {
		rec = core.NewRecord(col)
		rec.Set("server", serverID)
	}

	rec.Set("name", name)
	rec.Set("driver", driver)
	rec.Set("in_use", false)

	if saveErr := s.app.Save(rec); saveErr != nil {
		slog.Warn("failed to save volume record after create", "volume_name", name, "error", saveErr)
	}
}
