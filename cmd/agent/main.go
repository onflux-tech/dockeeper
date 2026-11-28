package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/onflux-tech/dockeeper/internal/agent"
	"github.com/onflux-tech/dockeeper/internal/shared/logging"
)

// Set at build time via ldflags.
var (
	Version = "dev"
	Commit  = "unknown"
)

func main() {
	logging.ConfigureDefault()

	managerURL := flag.String("manager-url", "", "Manager gRPC address (host:port)")
	token := flag.String("token", "", "One-time enrollment token")
	dataDir := flag.String("data-dir", "./dk-agent-data", "Directory for config and certificates")
	flag.Parse()

	if *managerURL == "" {
		fmt.Fprintln(os.Stderr, "error: --manager-url is required")
		flag.Usage()
		os.Exit(1)
	}

	slog.Info("dockeeper-agent starting", "version", Version, "commit", Commit)

	// Propagate version to agent package.
	agent.Version = Version

	// Context cancelled on SIGTERM / SIGINT.
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()

	err := runLoop(ctx, func(ctx context.Context) error {
		return runOnce(ctx, *managerURL, *token, *dataDir)
	})
	if err != nil {
		slog.Error("agent exited with error", "error", err)
		os.Exit(1)
	}

	slog.Info("agent stopped")
}

func runOnce(ctx context.Context, managerURL, token, dataDir string) error {
	cfg, err := agent.LoadConfig(dataDir)
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}

	cfg.ManagerURL = managerURL

	a, err := agent.NewAgent(cfg, token)
	if err != nil {
		return fmt.Errorf("create agent: %w", err)
	}

	return a.Run(ctx)
}

func runLoop(ctx context.Context, run func(context.Context) error) error {
	for {
		err := run(ctx)
		switch {
		case errors.Is(err, agent.ErrServerDeleted):
			slog.Error("server was deleted on the manager; the agent will not re-enroll. Reinstall it with a new enrollment token.")
			<-ctx.Done()
			return nil
		case errors.Is(err, agent.ErrReEnrollmentNeeded):
			if ctx.Err() != nil {
				return nil
			}
			continue
		default:
			return err
		}
	}
}
