package services

import "strings"

const (
	AgentUpdateSourceBundled = "bundled"
	AgentUpdateSourceRelease = "release"
)

type AgentUpdateInput struct {
	InstalledVersion string
	BundledVersion   string
	BundledAvailable bool
	Release          *Release
	ReleaseHasAsset  bool
	AgentRuntime     string
}

type AgentUpdatePlan struct {
	Source       string `json:"source"`
	FromVersion  string `json:"from_version"`
	ToVersion    string `json:"to_version"`
	Available    bool   `json:"available"`
	AgentRuntime string `json:"agent_runtime"`
}

func ResolveAgentUpdate(in AgentUpdateInput) AgentUpdatePlan {
	plan := AgentUpdatePlan{
		FromVersion:  in.InstalledVersion,
		AgentRuntime: NormalizeAgentRuntime(in.AgentRuntime),
	}

	releaseAvailable := in.Release != nil && in.ReleaseHasAsset && in.Release.TagName != ""

	switch {
	case in.BundledAvailable && in.BundledVersion != "":
		plan.Source = AgentUpdateSourceBundled
		plan.ToVersion = in.BundledVersion
		if releaseAvailable && isNewerVersion(in.BundledVersion, in.Release.TagName) {
			plan.Source = AgentUpdateSourceRelease
			plan.ToVersion = in.Release.TagName
		}
	case releaseAvailable:
		plan.Source = AgentUpdateSourceRelease
		plan.ToVersion = in.Release.TagName
	}

	plan.Available = updateAvailable(in.InstalledVersion, plan.ToVersion)
	return plan
}

func comparableVersion(v string) string {
	return strings.TrimPrefix(v, "v")
}

func isComparableVersion(v string) bool {
	return isSemver(comparableVersion(v))
}

func updateAvailable(from, to string) bool {
	if to == "" {
		return false
	}
	if from == "" {
		return true
	}
	if comparableVersion(from) == comparableVersion(to) {
		return !isComparableVersion(to)
	}
	if !isComparableVersion(from) || !isComparableVersion(to) {
		return true
	}
	return isNewerVersion(from, to)
}
