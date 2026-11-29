package tunnel

import (
	"os"
	"strings"
)

const (
	AgentRuntimeHost   = "host"
	AgentRuntimeDocker = "docker"
)

var containerMarkers = []string{"/.dockerenv", "/run/.containerenv"}

var containerCgroupPaths = []string{"/proc/1/cgroup", "/proc/self/cgroup"}

var containerCgroupMarkers = []string{"/docker/", "/kubepods/", "/containerd/", "/libpod/"}

func detectAgentRuntime() string {
	for _, path := range containerMarkers {
		if _, err := os.Stat(path); err == nil {
			return AgentRuntimeDocker
		}
	}

	for _, path := range containerCgroupPaths {
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		for _, marker := range containerCgroupMarkers {
			if strings.Contains(string(data), marker) {
				return AgentRuntimeDocker
			}
		}
	}

	return AgentRuntimeHost
}
