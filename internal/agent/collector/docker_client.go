package collector

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/docker/docker/api/types"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/events"
	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/api/types/image"
	"github.com/docker/docker/api/types/network"
	"github.com/docker/docker/api/types/volume"
	dockerclient "github.com/docker/docker/client"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/onflux-tech/dockeeper/internal/shared/constants"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

// ContainerMetrics holds per-container metrics extracted from Docker stats.
type ContainerMetrics struct {
	ContainerID string
	CPUPercent  float64
	MemUsed     uint64
	MemLimit    uint64
	NetRx       uint64
	NetTx       uint64
	BlockRead   uint64
	BlockWrite  uint64
	PIDs        uint32
}

type ContainerEvent struct {
	ContainerID string
	Action      string
}

// OrchestratorClient is the interface for collecting resource data from a
// container runtime (Docker, Podman, Kubernetes).
type OrchestratorClient interface {
	Type() string
	ListContainers(ctx context.Context) ([]*agentpb.ContainerInfo, error)
	ListContainerSummaries(ctx context.Context) ([]*agentpb.ContainerInfo, error)
	InspectContainer(ctx context.Context, containerID string) (*agentpb.ContainerInfo, error)
	WatchContainerEvents(ctx context.Context) (<-chan ContainerEvent, <-chan error)
	ListImages(ctx context.Context) ([]*agentpb.ImageInfo, error)
	ListNetworks(ctx context.Context) ([]*agentpb.NetworkInfo, error)
	ListVolumes(ctx context.Context) ([]*agentpb.VolumeInfo, error)
	ListContainerStats(ctx context.Context) ([]ContainerMetrics, error)
	ContainerLogs(ctx context.Context, containerID string, follow bool, tail string, since string) (io.ReadCloser, bool, error)
	Ping(ctx context.Context) error
	Close() error
}

// DockerClient implements OrchestratorClient using the Docker SDK.
type DockerClient struct {
	cli          *dockerclient.Client
	statsMu      sync.Mutex
	lastCPU      map[string]container.CPUStats
	imageDigests sync.Map

	volumeUsageMu sync.Mutex
	volumeUsage   map[string]uint64
	volumeUsageAt time.Time
}

const (
	volumeUsageTTL     = 5 * time.Minute
	volumeUsageTimeout = 10 * time.Second
)

// NewDockerClient creates a Docker client from environment settings.
func NewDockerClient() (*DockerClient, error) {
	cli, err := dockerclient.NewClientWithOpts(
		dockerclient.FromEnv,
		dockerclient.WithAPIVersionNegotiation(),
	)
	if err != nil {
		return nil, fmt.Errorf("create docker client: %w", err)
	}
	return &DockerClient{cli: cli, lastCPU: make(map[string]container.CPUStats)}, nil
}

func (d *DockerClient) Type() string {
	return constants.OrchestratorDocker
}

func (d *DockerClient) Ping(ctx context.Context) error {
	_, err := d.cli.Ping(ctx)
	return err
}

func (d *DockerClient) Close() error {
	return d.cli.Close()
}

func (d *DockerClient) imageDigest(ctx context.Context, imageID, imageRef string) string {
	if cached, ok := d.imageDigests.Load(imageID); ok {
		return imageDigestFromRepoDigests(imageRef, cached.([]string))
	}

	inspect, err := d.cli.ImageInspect(ctx, imageID)
	if err != nil {
		slog.Debug("inspect image digest failed", "image", imageID, "error", err)
		return ""
	}

	d.imageDigests.Store(imageID, inspect.RepoDigests)
	return imageDigestFromRepoDigests(imageRef, inspect.RepoDigests)
}

func (d *DockerClient) ListContainers(ctx context.Context) ([]*agentpb.ContainerInfo, error) {
	containers, err := d.cli.ContainerList(ctx, container.ListOptions{All: true})
	if err != nil {
		return nil, fmt.Errorf("docker container list: %w", err)
	}

	result := make([]*agentpb.ContainerInfo, 0, len(containers))
	for _, c := range containers {
		info, err := d.inspectContainer(ctx, c.ID)
		if err != nil {
			slog.Warn("failed to inspect container, using summary", "id", c.ID[:12], "error", err)
			info = containerFromSummary(&c)
		}
		result = append(result, info)
	}
	return result, nil
}

func (d *DockerClient) ListContainerSummaries(ctx context.Context) ([]*agentpb.ContainerInfo, error) {
	containers, err := d.cli.ContainerList(ctx, container.ListOptions{All: true})
	if err != nil {
		return nil, fmt.Errorf("docker container list: %w", err)
	}

	result := make([]*agentpb.ContainerInfo, 0, len(containers))
	for _, c := range containers {
		result = append(result, containerFromSummary(&c))
	}
	return result, nil
}

func (d *DockerClient) InspectContainer(ctx context.Context, containerID string) (*agentpb.ContainerInfo, error) {
	return d.inspectContainer(ctx, containerID)
}

func (d *DockerClient) WatchContainerEvents(ctx context.Context) (<-chan ContainerEvent, <-chan error) {
	messages, errs := d.cli.Events(ctx, events.ListOptions{
		Filters: filters.NewArgs(
			filters.Arg("type", string(events.ContainerEventType)),
			filters.Arg("type", string(events.NetworkEventType)),
		),
	})

	out := make(chan ContainerEvent, 16)
	outErr := make(chan error, 1)
	go func() {
		defer close(out)
		defer close(outErr)
		for {
			select {
			case <-ctx.Done():
				return
			case msg, ok := <-messages:
				if !ok {
					return
				}
				event, relevant := containerEventFrom(msg)
				if !relevant {
					continue
				}
				select {
				case out <- event:
				case <-ctx.Done():
					return
				}
			case err, ok := <-errs:
				if ok && err != nil {
					select {
					case outErr <- err:
					case <-ctx.Done():
					}
				}
				return
			}
		}
	}()
	return out, outErr
}

func containerEventFrom(msg events.Message) (ContainerEvent, bool) {
	if msg.Type != events.NetworkEventType {
		return ContainerEvent{ContainerID: msg.Actor.ID, Action: string(msg.Action)}, true
	}
	if msg.Action != events.ActionConnect && msg.Action != events.ActionDisconnect {
		return ContainerEvent{}, false
	}
	containerID := msg.Actor.Attributes["container"]
	if containerID == "" {
		return ContainerEvent{}, false
	}
	return ContainerEvent{ContainerID: containerID, Action: "network_" + string(msg.Action)}, true
}

func (d *DockerClient) inspectContainer(ctx context.Context, id string) (*agentpb.ContainerInfo, error) {
	inspect, err := d.cli.ContainerInspect(ctx, id)
	if err != nil {
		return nil, err
	}

	portsJSON := marshalJSON(inspect.NetworkSettings.Ports)
	labelsJSON := marshalJSON(inspect.Config.Labels)
	mountsJSON := marshalJSON(inspect.Mounts)
	networksJSON := marshalJSON(inspect.NetworkSettings.Networks)

	var limits *agentpb.ResourceLimits
	if inspect.HostConfig != nil {
		var pidsLimit uint32
		if inspect.HostConfig.PidsLimit != nil {
			pidsLimit = uint32(*inspect.HostConfig.PidsLimit)
		}
		limits = &agentpb.ResourceLimits{
			CpuLimit:  float64(inspect.HostConfig.NanoCPUs) / 1e9,
			MemLimit:  uint64(inspect.HostConfig.Memory),
			PidsLimit: pidsLimit,
		}
	}

	var restartPolicy string
	if inspect.HostConfig != nil {
		restartPolicy = string(inspect.HostConfig.RestartPolicy.Name)
	}

	createdAt := parseDockerTime(inspect.Created)
	startedAt := parseDockerTime(inspect.State.StartedAt)

	name := strings.TrimPrefix(inspect.Name, "/")

	return &agentpb.ContainerInfo{
		ContainerId:    inspect.ID[:12],
		Name:           name,
		Image:          inspect.Config.Image,
		Status:         inspect.State.Status,
		PortsJson:      portsJSON,
		LabelsJson:     labelsJSON,
		VolumesJson:    mountsJSON,
		NetworksJson:   networksJSON,
		ResourceLimits: limits,
		RestartPolicy:  restartPolicy,
		Command:        strings.Join(inspect.Config.Cmd, " "),
		Entrypoint:     strings.Join(inspect.Config.Entrypoint, " "),
		CreatedAt:      createdAt,
		StartedAt:      startedAt,
		ImageDigest:    d.imageDigest(ctx, inspect.Image, inspect.Config.Image),
	}, nil
}

func containerFromSummary(c *container.Summary) *agentpb.ContainerInfo {
	name := ""
	if len(c.Names) > 0 {
		name = strings.TrimPrefix(c.Names[0], "/")
	}
	return &agentpb.ContainerInfo{
		ContainerId: c.ID[:12],
		Name:        name,
		Image:       c.Image,
		Status:      c.State,
		PortsJson:   marshalJSON(c.Ports),
		LabelsJson:  marshalJSON(c.Labels),
		CreatedAt:   timestamppb.New(time.Unix(c.Created, 0)),
	}
}

func imageDigestFromRepoDigests(imageRef string, repoDigests []string) string {
	if idx := strings.Index(imageRef, "@"); idx >= 0 {
		return imageRef[idx+1:]
	}

	repo := imageRef
	if idx := strings.LastIndex(repo, ":"); idx >= 0 && !strings.Contains(repo[idx+1:], "/") {
		repo = repo[:idx]
	}
	repo = normalizeImageRepo(repo)

	for _, entry := range repoDigests {
		name, digest, ok := strings.Cut(entry, "@")
		if ok && normalizeImageRepo(name) == repo {
			return digest
		}
	}
	if len(repoDigests) > 0 {
		if _, digest, ok := strings.Cut(repoDigests[0], "@"); ok {
			return digest
		}
	}
	return ""
}

func normalizeImageRepo(repo string) string {
	repo = strings.TrimPrefix(repo, "docker.io/")
	repo = strings.TrimPrefix(repo, "index.docker.io/")
	repo = strings.TrimPrefix(repo, "registry-1.docker.io/")
	repo = strings.TrimPrefix(repo, "library/")
	return repo
}

func (d *DockerClient) ListImages(ctx context.Context) ([]*agentpb.ImageInfo, error) {
	images, err := d.cli.ImageList(ctx, image.ListOptions{})
	if err != nil {
		return nil, fmt.Errorf("docker image list: %w", err)
	}

	// Build set of images in use by containers.
	usedImages := d.usedImageIDs(ctx)

	result := make([]*agentpb.ImageInfo, 0, len(images))
	for _, img := range images {
		imgID := strings.TrimPrefix(img.ID, "sha256:")
		if len(imgID) > constants.ImageShortIDLength {
			imgID = imgID[:constants.ImageShortIDLength]
		}
		tags := img.RepoTags
		if len(tags) == 0 {
			tags = repoNamesFromDigests(img.RepoDigests)
		}
		result = append(result, &agentpb.ImageInfo{
			ImageId:   imgID,
			Tags:      tags,
			Size:      uint64(img.Size),
			CreatedAt: timestamppb.New(time.Unix(img.Created, 0)),
			InUse:     usedImages[img.ID],
		})
	}
	return result, nil
}

func (d *DockerClient) usedImageIDs(ctx context.Context) map[string]bool {
	containers, err := d.cli.ContainerList(ctx, container.ListOptions{All: true})
	if err != nil {
		return nil
	}
	used := make(map[string]bool, len(containers))
	for _, c := range containers {
		used[c.ImageID] = true
	}
	return used
}

// repoNamesFromDigests extracts repository names from RepoDigests entries
// (e.g. "n8nio/n8n@sha256:abc..." → "n8nio/n8n:<none>"). This is used as a
// fallback when RepoTags is empty (image lost its tag to a newer pull).
func repoNamesFromDigests(digests []string) []string {
	if len(digests) == 0 {
		return nil
	}
	names := make([]string, 0, len(digests))
	for _, d := range digests {
		if repo, _, ok := strings.Cut(d, "@"); ok && repo != "" && repo != "<none>" {
			names = append(names, repo+":<none>")
		}
	}
	return names
}

func (d *DockerClient) ListNetworks(ctx context.Context) ([]*agentpb.NetworkInfo, error) {
	networks, err := d.cli.NetworkList(ctx, network.ListOptions{})
	if err != nil {
		return nil, fmt.Errorf("docker network list: %w", err)
	}

	result := make([]*agentpb.NetworkInfo, 0, len(networks))
	for _, n := range networks {
		nID := n.ID
		if len(nID) > 12 {
			nID = nID[:12]
		}

		var subnet, gateway string
		if len(n.IPAM.Config) > 0 {
			subnet = n.IPAM.Config[0].Subnet
			gateway = n.IPAM.Config[0].Gateway
		}

		result = append(result, &agentpb.NetworkInfo{
			NetworkId:  nID,
			Name:       n.Name,
			Driver:     n.Driver,
			Scope:      n.Scope,
			Subnet:     subnet,
			Gateway:    gateway,
			Internal:   n.Internal,
			LabelsJson: marshalJSON(n.Labels),
		})
	}
	return result, nil
}

func (d *DockerClient) ListVolumes(ctx context.Context) ([]*agentpb.VolumeInfo, error) {
	resp, err := d.cli.VolumeList(ctx, volume.ListOptions{})
	if err != nil {
		return nil, fmt.Errorf("docker volume list: %w", err)
	}

	// Build set of volumes in use.
	usedVolumes := d.usedVolumeNames(ctx)
	sizes := d.volumeSizes(ctx)

	result := make([]*agentpb.VolumeInfo, 0, len(resp.Volumes))
	for _, v := range resp.Volumes {
		result = append(result, &agentpb.VolumeInfo{
			Name:       v.Name,
			Driver:     v.Driver,
			Mountpoint: v.Mountpoint,
			Size:       sizes[v.Name],
			LabelsJson: marshalJSON(v.Labels),
			InUse:      usedVolumes[v.Name],
		})
	}
	return result, nil
}

func (d *DockerClient) volumeSizes(ctx context.Context) map[string]uint64 {
	d.volumeUsageMu.Lock()
	if !d.volumeUsageAt.IsZero() && time.Since(d.volumeUsageAt) < volumeUsageTTL {
		usage := d.volumeUsage
		d.volumeUsageMu.Unlock()
		return usage
	}
	d.volumeUsageMu.Unlock()

	usage, err := d.fetchVolumeSizes(ctx)
	if err != nil {
		slog.Warn("docker volume usage unavailable", "error", err)
	}

	d.volumeUsageMu.Lock()
	defer d.volumeUsageMu.Unlock()
	if err == nil {
		d.volumeUsage = usage
	}
	d.volumeUsageAt = time.Now()
	return d.volumeUsage
}

func (d *DockerClient) fetchVolumeSizes(ctx context.Context) (map[string]uint64, error) {
	usageCtx, cancel := context.WithTimeout(ctx, volumeUsageTimeout)
	defer cancel()

	usage, err := d.cli.DiskUsage(usageCtx, types.DiskUsageOptions{Types: []types.DiskUsageObject{types.VolumeObject}})
	if err != nil {
		return nil, err
	}

	sizes := make(map[string]uint64, len(usage.Volumes))
	for _, v := range usage.Volumes {
		if v == nil || v.UsageData == nil || v.UsageData.Size <= 0 {
			continue
		}
		sizes[v.Name] = uint64(v.UsageData.Size)
	}
	return sizes, nil
}

// ContainerLogs returns a reader for container logs and whether the container uses TTY mode.
func (d *DockerClient) ContainerLogs(ctx context.Context, containerID string, follow bool, tail string, since string) (io.ReadCloser, bool, error) {
	inspect, err := d.cli.ContainerInspect(ctx, containerID)
	if err != nil {
		return nil, false, fmt.Errorf("inspect container: %w", err)
	}
	tty := inspect.Config.Tty

	opts := container.LogsOptions{
		ShowStdout: true,
		ShowStderr: true,
		Follow:     follow,
		Tail:       tail,
		Timestamps: true,
	}
	if since != "" {
		opts.Since = since
	}

	reader, err := d.cli.ContainerLogs(ctx, containerID, opts)
	if err != nil {
		return nil, false, fmt.Errorf("container logs: %w", err)
	}
	return reader, tty, nil
}

const containerStatsConcurrency = 8

func (d *DockerClient) ListContainerStats(ctx context.Context) ([]ContainerMetrics, error) {
	d.statsMu.Lock()
	defer d.statsMu.Unlock()

	containers, err := d.cli.ContainerList(ctx, container.ListOptions{})
	if err != nil {
		return nil, fmt.Errorf("docker container list for stats: %w", err)
	}

	samples := make([]container.StatsResponse, len(containers))
	collected := make([]bool, len(containers))
	sem := make(chan struct{}, containerStatsConcurrency)
	var wg sync.WaitGroup

schedule:
	for i := range containers {
		select {
		case sem <- struct{}{}:
		case <-ctx.Done():
			break schedule
		}
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			defer func() { <-sem }()

			id := containers[i].ID
			shortID := id
			if len(shortID) > 12 {
				shortID = shortID[:12]
			}

			statsResp, err := d.cli.ContainerStatsOneShot(ctx, id)
			if err != nil {
				slog.Warn("failed to get container stats", "id", shortID, "error", err)
				return
			}

			if decErr := json.NewDecoder(statsResp.Body).Decode(&samples[i]); decErr != nil {
				if closeErr := statsResp.Body.Close(); closeErr != nil {
					slog.Warn("failed to close stats body", "id", shortID, "error", closeErr)
				}
				slog.Warn("failed to decode container stats", "id", shortID, "error", decErr)
				return
			}
			if closeErr := statsResp.Body.Close(); closeErr != nil {
				slog.Warn("failed to close stats body", "id", shortID, "error", closeErr)
			}
			collected[i] = true
		}(i)
	}
	wg.Wait()

	if err := ctx.Err(); err != nil {
		return nil, err
	}

	seen := make(map[string]struct{}, len(containers))
	for _, c := range containers {
		seen[c.ID] = struct{}{}
	}
	for id := range d.lastCPU {
		if _, ok := seen[id]; !ok {
			delete(d.lastCPU, id)
		}
	}

	result := make([]ContainerMetrics, 0, len(containers))
	for i := range containers {
		if !collected[i] {
			continue
		}

		id := containers[i].ID
		shortID := id
		if len(shortID) > 12 {
			shortID = shortID[:12]
		}

		stats := &samples[i]
		m := ContainerMetrics{
			ContainerID: shortID,
			MemUsed:     stats.MemoryStats.Usage,
			MemLimit:    stats.MemoryStats.Limit,
			PIDs:        uint32(stats.PidsStats.Current),
		}

		if prev, ok := d.lastCPU[id]; ok {
			stats.PreCPUStats = prev
			m.CPUPercent = calculateCPUPercent(stats)
		}
		d.lastCPU[id] = stats.CPUStats

		for _, ns := range stats.Networks {
			m.NetRx += ns.RxBytes
			m.NetTx += ns.TxBytes
		}

		for _, entry := range stats.BlkioStats.IoServiceBytesRecursive {
			switch entry.Op {
			case "read", "Read":
				m.BlockRead += entry.Value
			case "write", "Write":
				m.BlockWrite += entry.Value
			}
		}

		result = append(result, m)
	}

	slices.SortFunc(result, func(a, b ContainerMetrics) int {
		return strings.Compare(a.ContainerID, b.ContainerID)
	})
	return result, nil
}

func calculateCPUPercent(stats *container.StatsResponse) float64 {
	cpuDelta := float64(stats.CPUStats.CPUUsage.TotalUsage - stats.PreCPUStats.CPUUsage.TotalUsage)
	systemDelta := float64(stats.CPUStats.SystemUsage - stats.PreCPUStats.SystemUsage)

	if systemDelta <= 0 || cpuDelta < 0 {
		return 0
	}

	cpus := float64(stats.CPUStats.OnlineCPUs)
	if cpus == 0 {
		cpus = float64(len(stats.CPUStats.CPUUsage.PercpuUsage))
	}
	if cpus == 0 {
		cpus = 1
	}

	pct := (cpuDelta / systemDelta) * cpus * 100.0
	if pct > 100*cpus {
		pct = 100 * cpus
	}
	return pct
}

func (d *DockerClient) usedVolumeNames(ctx context.Context) map[string]bool {
	containers, err := d.cli.ContainerList(ctx, container.ListOptions{All: true})
	if err != nil {
		return nil
	}
	used := make(map[string]bool)
	for _, c := range containers {
		for _, m := range c.Mounts {
			if m.Type == "volume" {
				used[m.Name] = true
			}
		}
	}
	return used
}

func marshalJSON(v any) string {
	data, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	return string(data)
}

func parseDockerTime(s string) *timestamppb.Timestamp {
	if s == "" || s == "0001-01-01T00:00:00Z" {
		return nil
	}
	t, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		return nil
	}
	return timestamppb.New(t)
}
