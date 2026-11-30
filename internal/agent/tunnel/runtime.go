package tunnel

import (
	"os"
	"strings"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
)

const (
	AgentRuntimeHost   = constants.AgentRuntimeHost
	AgentRuntimeDocker = constants.AgentRuntimeDocker
)

var containerMarkers = []string{"/.dockerenv", "/run/.containerenv"}

var containerCgroupPaths = []string{"/proc/1/cgroup", "/proc/self/cgroup"}

var containerCgroupMarkers = []string{"/docker/", "/kubepods/", "kubepods.slice", "/containerd/", "cri-containerd-", "/libpod/"}

func detectAgentRuntime() string {
	return detectAgentRuntimeFrom(containerMarkers, containerCgroupPaths, containerCgroupMarkers)
}

func detectAgentRuntimeFrom(markers, cgroupPaths, cgroupMarkers []string) string {
	for _, path := range markers {
		if _, err := os.Stat(path); err == nil {
			return AgentRuntimeDocker
		}
	}

	for _, path := range cgroupPaths {
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		for _, marker := range cgroupMarkers {
			if strings.Contains(string(data), marker) {
				return AgentRuntimeDocker
			}
		}
	}

	return AgentRuntimeHost
}
