package services

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestResolveAgentUpdate(t *testing.T) {
	tests := []struct {
		name          string
		in            AgentUpdateInput
		wantSource    string
		wantTo        string
		wantAvailable bool
	}{
		{
			name: "bundled older than release",
			in: AgentUpdateInput{
				InstalledVersion: "v0.9.0",
				BundledVersion:   "v0.9.0",
				BundledAvailable: true,
				Release:          &Release{TagName: "v0.10.0"},
				ReleaseHasAsset:  true,
			},
			wantSource:    AgentUpdateSourceRelease,
			wantTo:        "v0.10.0",
			wantAvailable: true,
		},
		{
			name: "bundled newer than release",
			in: AgentUpdateInput{
				InstalledVersion: "v0.9.0",
				BundledVersion:   "v0.10.0",
				BundledAvailable: true,
				Release:          &Release{TagName: "v0.9.0"},
				ReleaseHasAsset:  true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.10.0",
			wantAvailable: true,
		},
		{
			name: "equal versions prefer bundled",
			in: AgentUpdateInput{
				InstalledVersion: "v0.9.0",
				BundledVersion:   "v0.10.0",
				BundledAvailable: true,
				Release:          &Release{TagName: "v0.10.0"},
				ReleaseHasAsset:  true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.10.0",
			wantAvailable: true,
		},
		{
			name: "release without asset",
			in: AgentUpdateInput{
				InstalledVersion: "v0.9.0",
				BundledVersion:   "v0.9.0",
				BundledAvailable: true,
				Release:          &Release{TagName: "v0.10.0"},
				ReleaseHasAsset:  false,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.9.0",
			wantAvailable: false,
		},
		{
			name: "release only",
			in: AgentUpdateInput{
				InstalledVersion: "v0.9.0",
				Release:          &Release{TagName: "v0.10.0"},
				ReleaseHasAsset:  true,
			},
			wantSource:    AgentUpdateSourceRelease,
			wantTo:        "v0.10.0",
			wantAvailable: true,
		},
		{
			name: "bundled only offline",
			in: AgentUpdateInput{
				InstalledVersion: "v0.8.0",
				BundledVersion:   "v0.9.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.9.0",
			wantAvailable: true,
		},
		{
			name: "already up to date",
			in: AgentUpdateInput{
				InstalledVersion: "v0.10.0",
				BundledVersion:   "v0.10.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.10.0",
			wantAvailable: false,
		},
		{
			name: "unknown installed",
			in: AgentUpdateInput{
				BundledVersion:   "v0.10.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.10.0",
			wantAvailable: true,
		},
		{
			name: "dev equal",
			in: AgentUpdateInput{
				InstalledVersion: "dev",
				BundledVersion:   "dev",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "dev",
			wantAvailable: true,
		},
		{
			name: "latest equal",
			in: AgentUpdateInput{
				InstalledVersion: "latest",
				BundledVersion:   "latest",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "latest",
			wantAvailable: true,
		},
		{
			name: "develop installed semver bundled",
			in: AgentUpdateInput{
				InstalledVersion: "develop",
				BundledVersion:   "v0.10.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.10.0",
			wantAvailable: true,
		},
		{
			name: "semver downgrade refused",
			in: AgentUpdateInput{
				InstalledVersion: "v0.10.0",
				BundledVersion:   "v0.9.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "v0.9.0",
			wantAvailable: false,
		},
		{
			name: "semver installed dev target",
			in: AgentUpdateInput{
				InstalledVersion: "v0.9.0",
				BundledVersion:   "dev",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "dev",
			wantAvailable: true,
		},
		{
			name: "prefixless installed v-prefixed target",
			in: AgentUpdateInput{
				InstalledVersion: "0.10.0",
				BundledVersion:   "0.9.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "0.9.0",
			wantAvailable: false,
		},
		{
			name: "v-prefixed installed prefixless target",
			in: AgentUpdateInput{
				InstalledVersion: "v0.10.0",
				BundledVersion:   "0.9.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "0.9.0",
			wantAvailable: false,
		},
		{
			name: "same version mixed prefix",
			in: AgentUpdateInput{
				InstalledVersion: "v0.10.0",
				BundledVersion:   "0.10.0",
				BundledAvailable: true,
			},
			wantSource:    AgentUpdateSourceBundled,
			wantTo:        "0.10.0",
			wantAvailable: false,
		},
		{
			name: "prefixless installed newer release",
			in: AgentUpdateInput{
				InstalledVersion: "0.9.0",
				BundledVersion:   "0.9.0",
				BundledAvailable: true,
				Release:          &Release{TagName: "v0.10.0"},
				ReleaseHasAsset:  true,
			},
			wantSource:    AgentUpdateSourceRelease,
			wantTo:        "v0.10.0",
			wantAvailable: true,
		},
		{
			name: "no binary",
			in: AgentUpdateInput{
				InstalledVersion: "v0.9.0",
			},
			wantSource:    "",
			wantTo:        "",
			wantAvailable: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ResolveAgentUpdate(tt.in)
			require.Equal(t, tt.wantSource, got.Source)
			require.Equal(t, tt.in.InstalledVersion, got.FromVersion)
			require.Equal(t, tt.wantTo, got.ToVersion)
			require.Equal(t, tt.wantAvailable, got.Available)
		})
	}
}

func TestResolveAgentUpdateRuntime(t *testing.T) {
	require.Equal(t, AgentRuntimeUnknown, ResolveAgentUpdate(AgentUpdateInput{}).AgentRuntime)
	require.Equal(t, AgentRuntimeHost, ResolveAgentUpdate(AgentUpdateInput{AgentRuntime: "host"}).AgentRuntime)
	require.Equal(t, AgentRuntimeDocker, ResolveAgentUpdate(AgentUpdateInput{AgentRuntime: "docker"}).AgentRuntime)
	require.Equal(t, AgentRuntimeUnknown, ResolveAgentUpdate(AgentUpdateInput{AgentRuntime: "weird"}).AgentRuntime)
}

func TestHasAssetMatchesReleaseName(t *testing.T) {
	svc := &SelfUpdateService{}
	release := &Release{Assets: []ReleaseAsset{
		{Name: "checksums.txt"},
		{Name: "dockeeper-agent_0.10.0_linux_amd64.tar.gz"},
	}}
	require.True(t, svc.HasAsset(release, "linux", "amd64"))
	require.False(t, svc.HasAsset(release, "linux", "arm64"))
	require.False(t, svc.HasAsset(nil, "linux", "amd64"))
}
