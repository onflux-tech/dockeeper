package services

import (
	"testing"

	dockerregistry "github.com/docker/docker/api/types/registry"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNormalizeRegistryHost(t *testing.T) {
	cases := []struct {
		host string
		want string
	}{
		{host: "docker.io", want: "registry-1.docker.io"},
		{host: "index.docker.io", want: "registry-1.docker.io"},
		{host: "registry-1.docker.io", want: "registry-1.docker.io"},
		{host: "DOCKER.IO", want: "registry-1.docker.io"},
		{host: "  ghcr.io  ", want: "ghcr.io"},
		{host: "GHCR.IO", want: "ghcr.io"},
		{host: "registry.example.com:5000", want: "registry.example.com:5000"},
		{host: "Registry.Example.com:5000", want: "registry.example.com:5000"},
		{host: "", want: ""},
	}

	for _, tc := range cases {
		t.Run(tc.host, func(t *testing.T) {
			assert.Equal(t, tc.want, NormalizeRegistryHost(tc.host))
		})
	}
}

func TestParseImageRefNormalizesRegistry(t *testing.T) {
	cases := []struct {
		ref        string
		registry   string
		repository string
		tag        string
	}{
		{ref: "user/repo", registry: "registry-1.docker.io", repository: "user/repo", tag: "latest"},
		{ref: "docker.io/user/repo", registry: "registry-1.docker.io", repository: "user/repo", tag: "latest"},
		{ref: "registry-1.docker.io/user/repo", registry: "registry-1.docker.io", repository: "user/repo", tag: "latest"},
		{ref: "DOCKER.IO/user/repo", registry: "registry-1.docker.io", repository: "user/repo", tag: "latest"},
		{ref: "nginx", registry: "registry-1.docker.io", repository: "library/nginx", tag: "latest"},
		{ref: "ghcr.io/Acme/App", registry: "ghcr.io", repository: "Acme/App", tag: "latest"},
		{ref: "registry.example.com:5000/team/app:1.0", registry: "registry.example.com:5000", repository: "team/app", tag: "1.0"},
	}

	for _, tc := range cases {
		t.Run(tc.ref, func(t *testing.T) {
			ref := ParseImageRef(tc.ref)
			assert.Equal(t, tc.registry, ref.Registry)
			assert.Equal(t, tc.repository, ref.Repository)
			assert.Equal(t, tc.tag, ref.Tag)
		})
	}
}

func TestAuthForEncodesCredential(t *testing.T) {
	adapter := NewRegistryAdapter("")
	adapter.SetCredentials(map[string]RegistryCredential{
		"registry-1.docker.io": {Username: "alice", Password: "secret"},
		"ghcr.io":              {Username: "", Password: "ignored"},
	})

	for _, imageRef := range []string{
		"user/repo",
		"docker.io/user/repo",
		"DOCKER.IO/user/repo",
		"registry-1.docker.io/user/repo",
	} {
		t.Run(imageRef, func(t *testing.T) {
			auth := adapter.AuthFor(imageRef)
			require.NotEmpty(t, auth)

			cfg, err := dockerregistry.DecodeAuthConfig(auth)
			require.NoError(t, err)
			assert.Equal(t, "alice", cfg.Username)
			assert.Equal(t, "secret", cfg.Password)
		})
	}

	assert.Empty(t, adapter.AuthFor("ghcr.io/acme/app"))
	assert.Empty(t, adapter.AuthFor("quay.io/acme/app"))
}
