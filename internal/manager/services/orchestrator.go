package services

import "github.com/onflux-tech/dockeeper/internal/shared/constants"

func NormalizeOrchestrator(raw string) string {
	switch raw {
	case constants.OrchestratorDocker, constants.OrchestratorPodman, constants.OrchestratorKubernetes:
		return raw
	default:
		return ""
	}
}
