package executor

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sync"

	"github.com/onflux-tech/dockeeper/internal/shared/security"
)

// ComposeOutputLine represents a single line of output from docker compose.
type ComposeOutputLine struct {
	Line   string
	Stream string // "stdout" or "stderr"
}

// ComposeResult holds the outcome of a docker compose operation.
type ComposeResult struct {
	ExitCode int
	Error    string
}

type ComposeSpec struct {
	ProjectName string
	WorkingDir  string
	Files       []string
	YAMLContent string
}

const composeDataDir = "compose"

// ComposeRunner executes docker compose CLI commands and streams output.
type ComposeRunner struct {
	dataDir string
}

// NewComposeRunner creates a new ComposeRunner.
func NewComposeRunner(dataDir string) *ComposeRunner {
	return &ComposeRunner{dataDir: dataDir}
}

func (r *ComposeRunner) prepare(spec ComposeSpec) (ComposeSpec, error) {
	if spec.YAMLContent == "" {
		if spec.WorkingDir == "" && len(spec.Files) == 0 {
			return spec, fmt.Errorf("compose request for %q has no yaml content or working directory", spec.ProjectName)
		}
		return spec, nil
	}

	if err := security.ValidateContainerName(spec.ProjectName); err != nil {
		return spec, err
	}

	dir, err := filepath.Abs(filepath.Join(r.dataDir, composeDataDir, spec.ProjectName))
	if err != nil {
		return spec, fmt.Errorf("resolve compose directory: %w", err)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return spec, fmt.Errorf("create compose directory: %w", err)
	}

	file := filepath.Join(dir, "compose.yaml")
	tmp, err := os.CreateTemp(dir, "compose-*.yaml")
	if err != nil {
		return spec, fmt.Errorf("create compose file: %w", err)
	}
	tmpName := tmp.Name()
	if _, err := tmp.WriteString(spec.YAMLContent); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return spec, fmt.Errorf("write compose file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return spec, fmt.Errorf("write compose file: %w", err)
	}
	if err := os.Rename(tmpName, file); err != nil {
		_ = os.Remove(tmpName)
		return spec, fmt.Errorf("replace compose file: %w", err)
	}

	spec.WorkingDir = dir
	spec.Files = []string{file}
	return spec, nil
}

// buildArgs constructs the common docker compose CLI arguments.
func buildArgs(projectName, workingDir string, files []string, subcommand string, extra ...string) []string {
	args := []string{"compose"}

	if projectName != "" {
		args = append(args, "-p", projectName)
	}

	if workingDir != "" {
		args = append(args, "--project-directory", workingDir)
	}

	for _, f := range files {
		args = append(args, "-f", f)
	}

	args = append(args, subcommand)
	args = append(args, extra...)

	return args
}

// RunCompose executes a docker compose subcommand and streams output lines
// through the returned channel. The channel is closed when the command finishes.
// The ComposeResult is sent as context on completion.
func (r *ComposeRunner) RunCompose(
	ctx context.Context,
	spec ComposeSpec,
	subcommand string,
	extra ...string,
) (<-chan ComposeOutputLine, <-chan ComposeResult) {
	outCh := make(chan ComposeOutputLine, 64)
	doneCh := make(chan ComposeResult, 1)

	go func() {
		defer close(outCh)
		defer close(doneCh)

		spec, err := r.prepare(spec)
		if err != nil {
			doneCh <- ComposeResult{ExitCode: -1, Error: err.Error()}
			return
		}

		args := buildArgs(spec.ProjectName, spec.WorkingDir, spec.Files, subcommand, extra...)
		cmd := exec.CommandContext(ctx, "docker", args...)

		if spec.WorkingDir != "" {
			cmd.Dir = spec.WorkingDir
		}

		stdout, err := cmd.StdoutPipe()
		if err != nil {
			doneCh <- ComposeResult{ExitCode: -1, Error: fmt.Sprintf("stdout pipe: %s", err.Error())}
			return
		}

		stderr, err := cmd.StderrPipe()
		if err != nil {
			doneCh <- ComposeResult{ExitCode: -1, Error: fmt.Sprintf("stderr pipe: %s", err.Error())}
			return
		}

		if err := cmd.Start(); err != nil {
			doneCh <- ComposeResult{ExitCode: -1, Error: fmt.Sprintf("start docker compose: %s", err.Error())}
			return
		}

		var wg sync.WaitGroup
		wg.Add(2)

		streamLines := func(reader io.Reader, stream string) {
			defer wg.Done()
			scanner := bufio.NewScanner(reader)
			scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
			for scanner.Scan() {
				outCh <- ComposeOutputLine{Line: scanner.Text(), Stream: stream}
			}
		}

		go streamLines(stdout, "stdout")
		go streamLines(stderr, "stderr")

		wg.Wait()

		waitErr := cmd.Wait()
		exitCode := 0
		var errMsg string

		if waitErr != nil {
			if exitErr, ok := waitErr.(*exec.ExitError); ok {
				exitCode = exitErr.ExitCode()
			} else {
				exitCode = -1
				errMsg = waitErr.Error()
			}
		}

		doneCh <- ComposeResult{ExitCode: exitCode, Error: errMsg}
	}()

	return outCh, doneCh
}

// Up runs `docker compose up -d`.
func (r *ComposeRunner) Up(ctx context.Context, spec ComposeSpec) (<-chan ComposeOutputLine, <-chan ComposeResult) {
	return r.RunCompose(ctx, spec, "up", "-d", "--remove-orphans")
}

// Down runs `docker compose down`.
func (r *ComposeRunner) Down(ctx context.Context, spec ComposeSpec) (<-chan ComposeOutputLine, <-chan ComposeResult) {
	return r.RunCompose(ctx, spec, "down", "--remove-orphans")
}

// Pull runs `docker compose pull`.
func (r *ComposeRunner) Pull(ctx context.Context, spec ComposeSpec) (<-chan ComposeOutputLine, <-chan ComposeResult) {
	return r.RunCompose(ctx, spec, "pull")
}

// Config runs `docker compose config` and returns the resolved YAML.
func (r *ComposeRunner) Config(ctx context.Context, spec ComposeSpec) (string, error) {
	prepared, err := r.prepare(spec)
	if err != nil {
		return "", err
	}

	args := buildArgs(prepared.ProjectName, prepared.WorkingDir, prepared.Files, "config")

	cmd := exec.CommandContext(ctx, "docker", args...)
	if prepared.WorkingDir != "" {
		cmd.Dir = prepared.WorkingDir
	}
	out, err := cmd.Output()
	if err != nil {
		return "", fmt.Errorf("docker compose config: %w", err)
	}
	return string(out), nil
}
