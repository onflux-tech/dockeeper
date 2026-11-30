package services

import "github.com/onflux-tech/dockeeper/internal/shared/constants"

const (
	AgentRuntimeUnknown = constants.AgentRuntimeUnknown
	AgentRuntimeHost    = constants.AgentRuntimeHost
	AgentRuntimeDocker  = constants.AgentRuntimeDocker
)

func NormalizeAgentRuntime(raw string) string {
	switch raw {
	case AgentRuntimeHost, AgentRuntimeDocker:
		return raw
	default:
		return AgentRuntimeUnknown
	}
}
