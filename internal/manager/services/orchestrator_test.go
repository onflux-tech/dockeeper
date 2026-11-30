package services

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestNormalizeOrchestrator(t *testing.T) {
	require.Equal(t, "docker", NormalizeOrchestrator("docker"))
	require.Equal(t, "podman", NormalizeOrchestrator("podman"))
	require.Equal(t, "kubernetes", NormalizeOrchestrator("kubernetes"))
	require.Empty(t, NormalizeOrchestrator(""))
	require.Empty(t, NormalizeOrchestrator("none"))
	require.Empty(t, NormalizeOrchestrator("containerd"))
}
