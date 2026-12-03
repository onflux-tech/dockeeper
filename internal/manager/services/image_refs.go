package services

import (
	"regexp"
	"strings"
)

type StoredImage struct {
	ID      string
	Server  string
	ImageID string
	Tags    []string
}

type ContainerImage struct {
	Server string
	Image  string
}

var imageIDPattern = regexp.MustCompile(`^(sha256:)?[0-9a-f]{12,64}$`)

func ImageContainerCounts(images []StoredImage, containers []ContainerImage) map[string]int {
	index := make(map[string][]string)
	for _, image := range images {
		keys := map[string]struct{}{"id " + shortImageID(image.ImageID): {}}
		for _, tag := range image.Tags {
			keys["ref "+normalizeImageReference(tag)] = struct{}{}
		}
		for key := range keys {
			index[image.Server+" "+key] = append(index[image.Server+" "+key], image.ID)
		}
	}

	counts := make(map[string]int)
	for _, container := range containers {
		for _, id := range matchingImages(index, container) {
			counts[id]++
		}
	}
	return counts
}

func matchingImages(index map[string][]string, container ContainerImage) []string {
	if imageIDPattern.MatchString(container.Image) {
		if ids := index[container.Server+" id "+shortImageID(container.Image)]; len(ids) > 0 {
			return ids
		}
	}
	return index[container.Server+" ref "+normalizeImageReference(container.Image)]
}

func normalizeImageReference(ref string) string {
	for _, prefix := range []string{"docker.io/", "index.docker.io/", "registry-1.docker.io/", "library/"} {
		ref = strings.TrimPrefix(ref, prefix)
	}
	name, _, digested := strings.Cut(ref, "@")
	if strings.LastIndex(name, ":") > strings.LastIndex(name, "/") {
		return name
	}
	if digested {
		return name + ":<none>"
	}
	return name + ":latest"
}
