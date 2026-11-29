package executor

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestComposeRunnerWritesManagedFile(t *testing.T) {
	t.Chdir(t.TempDir())

	runner := NewComposeRunner("agent-data")

	spec, err := runner.prepare(ComposeSpec{
		ProjectName: "stack-a",
		YAMLContent: "services:\n  app:\n    image: nginx:1.27\n",
	})
	require.NoError(t, err)

	expectedDir, err := filepath.Abs(filepath.Join("agent-data", "compose", "stack-a"))
	require.NoError(t, err)
	require.Equal(t, expectedDir, spec.WorkingDir)
	require.Equal(t, []string{filepath.Join(expectedDir, "compose.yaml")}, spec.Files)

	content, err := os.ReadFile(spec.Files[0])
	require.NoError(t, err)
	require.Equal(t, "services:\n  app:\n    image: nginx:1.27\n", string(content))
}

func TestComposeRunnerKeepsImportedLocation(t *testing.T) {
	runner := NewComposeRunner(t.TempDir())

	spec, err := runner.prepare(ComposeSpec{
		ProjectName: "imported-app",
		WorkingDir:  "/srv/imported",
		Files:       []string{"/srv/imported/compose.yaml"},
	})
	require.NoError(t, err)
	require.Equal(t, "/srv/imported", spec.WorkingDir)
	require.Equal(t, []string{"/srv/imported/compose.yaml"}, spec.Files)
}

func TestComposeRunnerRejectsEmptyManagedRequest(t *testing.T) {
	runner := NewComposeRunner(t.TempDir())

	_, err := runner.prepare(ComposeSpec{ProjectName: "stack-a"})
	require.Error(t, err)
}

func TestComposeRunnerRejectsUnsafeProjectName(t *testing.T) {
	runner := NewComposeRunner(t.TempDir())

	_, err := runner.prepare(ComposeSpec{ProjectName: "../escape", YAMLContent: "services: {}\n"})
	require.Error(t, err)
}

func TestRunComposeReportsPrepareError(t *testing.T) {
	runner := NewComposeRunner(t.TempDir())

	outCh, doneCh := runner.Up(context.Background(), ComposeSpec{ProjectName: "stack-a"})
	for range outCh {
	}

	result := <-doneCh
	require.Equal(t, -1, result.ExitCode)
	require.Contains(t, result.Error, "no yaml content")
}

func TestBuildArgsUsesProjectDirectory(t *testing.T) {
	args := buildArgs(
		"app",
		"/var/lib/dockeeper-agent/compose/app",
		[]string{"/var/lib/dockeeper-agent/compose/app/compose.yaml"},
		"up", "-d", "--remove-orphans",
	)
	require.Equal(t, []string{
		"compose",
		"-p", "app",
		"--project-directory", "/var/lib/dockeeper-agent/compose/app",
		"-f", "/var/lib/dockeeper-agent/compose/app/compose.yaml",
		"up", "-d", "--remove-orphans",
	}, args)
}
