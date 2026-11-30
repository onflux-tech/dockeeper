package grpc

import (
	"io"
	"log/slog"
	"time"

	"github.com/pocketbase/pocketbase/core"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/onflux-tech/dockeeper/internal/manager/channel"
	"github.com/onflux-tech/dockeeper/internal/manager/services"
	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

const heartbeatInterval = 15 * time.Second

// CommandChannelHandler implements the AgentCommandChannelService.
type CommandChannelHandler struct {
	agentpb.UnimplementedAgentCommandChannelServiceServer
	app      core.App
	registry *channel.Registry
}

// NewCommandChannelHandler creates the handler.
func NewCommandChannelHandler(app core.App, registry *channel.Registry) *CommandChannelHandler {
	return &CommandChannelHandler{app: app, registry: registry}
}

// OpenChannel handles the persistent bidirectional command stream.
// The agent connects on startup and keeps the stream alive.
func (h *CommandChannelHandler) OpenChannel(stream agentpb.AgentCommandChannelService_OpenChannelServer) error {
	// The mTLS interceptor has already set server_id in context.
	serverID, ok := ServerIDFromContext(stream.Context())
	if !ok {
		return status.Error(codes.Unauthenticated, "missing server_id from mTLS")
	}

	// Wait for ChannelInit as the first message.
	initMsg, err := stream.Recv()
	if err != nil {
		return status.Errorf(codes.InvalidArgument, "failed to receive init: %v", err)
	}

	init := initMsg.GetInit()
	if init == nil {
		return status.Error(codes.InvalidArgument, "first message must be ChannelInit")
	}

	// Verify the init server_id matches the mTLS CN.
	if init.ServerId != serverID {
		slog.Warn("channel init server_id mismatch",
			"mtls_cn", serverID,
			"init_server_id", init.ServerId,
		)
		return status.Error(codes.PermissionDenied, "server_id mismatch")
	}

	applyChannelInit(h.app, serverID, init)

	// Create and register the agent channel.
	agentCh := channel.NewAgentChannel(serverID, stream)
	h.registry.Register(serverID, agentCh)
	defer h.registry.Unregister(serverID)

	slog.Info("command channel opened", "server_id", serverID)

	// Start heartbeat sender.
	go h.heartbeatLoop(agentCh, stream.Context().Done())

	// Receive loop: routes heartbeats and command results.
	for {
		msg, recvErr := stream.Recv()
		if recvErr != nil {
			if recvErr == io.EOF {
				slog.Info("command channel closed by agent", "server_id", serverID)
				return nil
			}
			slog.Warn("command channel recv error", "server_id", serverID, "error", recvErr)
			return recvErr
		}

		switch payload := msg.Payload.(type) {
		case *agentpb.OpenChannelRequest_Heartbeat:
			agentCh.RecordHeartbeat()

		case *agentpb.OpenChannelRequest_CommandResult:
			agentCh.DeliverCommandResult(payload.CommandResult)

		default:
			slog.Warn("unknown command channel message", "server_id", serverID)
		}
	}
}

func applyChannelInit(app core.App, serverID string, init *agentpb.ChannelInit) {
	server, err := app.FindRecordById(constants.CollServers, serverID)
	if err != nil {
		slog.Warn("channel init: failed to find server", "server_id", serverID, "error", err)
		return
	}

	changed := false
	if version := init.GetAgentVersion(); version != "" && server.GetString("agent_version") != version {
		server.Set("agent_version", version)
		changed = true
	}

	runtime := services.NormalizeAgentRuntime(init.GetRuntime())
	if runtime == services.AgentRuntimeUnknown {
		runtime = ""
	}
	if server.GetString("agent_runtime") != runtime {
		server.Set("agent_runtime", runtime)
		changed = true
	}

	if reported := init.GetOrchestrator(); reported != "" && reported != constants.OrchestratorNone {
		orchestrator := services.NormalizeOrchestrator(reported)
		switch {
		case orchestrator == "":
			slog.Warn("channel init: unsupported orchestrator", "server_id", serverID, "orchestrator", reported)
		case server.GetString("orchestrator") != orchestrator:
			server.Set("orchestrator", orchestrator)
			changed = true
		}
	}

	if !changed {
		return
	}
	if err := app.Save(server); err != nil {
		slog.Warn("channel init: failed to update server", "server_id", serverID, "error", err)
	}
}

// heartbeatLoop sends periodic heartbeats to the agent.
func (h *CommandChannelHandler) heartbeatLoop(ch *channel.AgentChannel, done <-chan struct{}) {
	ticker := time.NewTicker(heartbeatInterval)
	defer ticker.Stop()

	for {
		select {
		case <-done:
			return
		case <-ch.Done():
			return
		case <-ticker.C:
			if err := ch.SendHeartbeat(); err != nil {
				slog.Warn("heartbeat send failed", "server_id", ch.ServerID, "error", err)
				return
			}
		}
	}
}
