package services

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestImageContainerCounts(t *testing.T) {
	images := []StoredImage{
		{ID: "nginx", Server: "a", ImageID: "111111111111", Tags: []string{"docker.io/library/nginx:latest"}},
		{ID: "api", Server: "a", ImageID: "222222222222", Tags: []string{"ghcr.io/acme/api:2.0", "ghcr.io/acme/api:latest"}},
		{ID: "digest", Server: "a", ImageID: "333333333333", Tags: []string{"redis:<none>"}},
		{ID: "bare", Server: "a", ImageID: "444444444444", Tags: nil},
		{ID: "port", Server: "a", ImageID: "555555555555", Tags: []string{"localhost:5000/web:latest"}},
		{ID: "other-server", Server: "b", ImageID: "111111111111", Tags: []string{"nginx:latest"}},
	}
	containers := []ContainerImage{
		{Server: "a", Image: "nginx"},
		{Server: "a", Image: "index.docker.io/library/nginx:latest"},
		{Server: "a", Image: "ghcr.io/acme/api:2.0@sha256:" + sixtyFour("a")},
		{Server: "a", Image: "ghcr.io/acme/api:latest"},
		{Server: "a", Image: "registry-1.docker.io/library/redis@sha256:" + sixtyFour("b")},
		{Server: "a", Image: "sha256:4444444444440000000000000000000000000000000000000000000000000000"},
		{Server: "a", Image: "444444444444"},
		{Server: "a", Image: "localhost:5000/web"},
		{Server: "a", Image: "postgres:16"},
	}

	counts := ImageContainerCounts(images, containers)

	assert.Equal(t, map[string]int{"nginx": 2, "api": 2, "digest": 1, "bare": 2, "port": 1}, counts)
}

func sixtyFour(digit string) string {
	out := ""
	for len(out) < 64 {
		out += digit
	}
	return out
}
