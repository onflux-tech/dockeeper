package services

const (
	AgentRuntimeUnknown = "unknown"
	AgentRuntimeHost    = "host"
	AgentRuntimeDocker  = "docker"
)

func NormalizeAgentRuntime(raw string) string {
	switch raw {
	case AgentRuntimeHost, AgentRuntimeDocker:
		return raw
	default:
		return AgentRuntimeUnknown
	}
}
