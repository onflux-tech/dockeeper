package grpc_handlers

import (
	"context"
	"log/slog"

	"github.com/onflux-tech/dockeeper/internal/agent/executor"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

// ComposeHandler implements AgentComposeServiceServer on the agent side.
type ComposeHandler struct {
	agentpb.UnimplementedAgentComposeServiceServer
	runner *executor.ComposeRunner
	logger *slog.Logger
}

// NewComposeHandler creates a compose handler.
func NewComposeHandler(logger *slog.Logger, dataDir string) *ComposeHandler {
	return &ComposeHandler{
		runner: executor.NewComposeRunner(dataDir),
		logger: logger,
	}
}

// composeSender abstracts the Send method shared by all compose stream types.
type composeSender interface {
	Send(*agentpb.ComposeOutput) error
}

func ComposeSpecFromRequest(req *agentpb.ComposeRequest) executor.ComposeSpec {
	return executor.ComposeSpec{
		ProjectName: req.GetProjectName(),
		WorkingDir:  req.GetWorkingDir(),
		Files:       req.GetFiles(),
		YAMLContent: req.GetYamlContent(),
	}
}

// ComposeUp runs `docker compose up -d` and streams output.
func (h *ComposeHandler) ComposeUp(req *agentpb.ComposeRequest, stream agentpb.AgentComposeService_ComposeUpServer) error {
	h.logger.Info("compose up", "project", req.GetProjectName(), "dir", req.GetWorkingDir())
	outCh, doneCh := h.runner.Up(stream.Context(), ComposeSpecFromRequest(req))
	return h.forward(stream, outCh, doneCh)
}

// ComposeDown runs `docker compose down` and streams output.
func (h *ComposeHandler) ComposeDown(req *agentpb.ComposeRequest, stream agentpb.AgentComposeService_ComposeDownServer) error {
	h.logger.Info("compose down", "project", req.GetProjectName(), "dir", req.GetWorkingDir())
	outCh, doneCh := h.runner.Down(stream.Context(), ComposeSpecFromRequest(req))
	return h.forward(stream, outCh, doneCh)
}

// ComposePull runs `docker compose pull` and streams output.
func (h *ComposeHandler) ComposePull(req *agentpb.ComposeRequest, stream agentpb.AgentComposeService_ComposePullServer) error {
	h.logger.Info("compose pull", "project", req.GetProjectName(), "dir", req.GetWorkingDir())
	outCh, doneCh := h.runner.Pull(stream.Context(), ComposeSpecFromRequest(req))
	return h.forward(stream, outCh, doneCh)
}

// ComposeConfig runs `docker compose config` and returns the resolved YAML.
func (h *ComposeHandler) ComposeConfig(ctx context.Context, req *agentpb.ComposeConfigRequest) (*agentpb.ComposeConfigResponse, error) {
	h.logger.Info("compose config", "project", req.GetProjectName(), "dir", req.GetWorkingDir())
	yaml, err := h.runner.Config(ctx, executor.ComposeSpec{
		ProjectName: req.GetProjectName(),
		WorkingDir:  req.GetWorkingDir(),
		Files:       req.GetFiles(),
	})
	if err != nil {
		return nil, err
	}
	return &agentpb.ComposeConfigResponse{YamlContent: yaml}, nil
}

// forward bridges compose output channels to a gRPC server stream.
func (h *ComposeHandler) forward(stream composeSender, outCh <-chan executor.ComposeOutputLine, doneCh <-chan executor.ComposeResult) error {
	for line := range outCh {
		if sendErr := stream.Send(&agentpb.ComposeOutput{
			Line:   line.Line,
			Stream: line.Stream,
		}); sendErr != nil {
			return sendErr
		}
	}

	result := <-doneCh

	return stream.Send(&agentpb.ComposeOutput{
		Done:     true,
		ExitCode: int32(result.ExitCode),
		Error:    result.Error,
	})
}
