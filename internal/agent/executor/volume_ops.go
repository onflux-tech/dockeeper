package executor

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/containerd/errdefs"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/volume"
)

var (
	nfsAddrPattern   = regexp.MustCompile(`^[A-Za-z0-9._:-]+$`)
	tmpfsSizePattern = regexp.MustCompile(`^[1-9][0-9]*[kKmMgG]?$`)
)

// CreateVolume creates a Docker volume with the given name, driver and labels.
func (e *DockerExecutor) CreateVolume(ctx context.Context, name, driver string, driverOpts, labels map[string]string) (string, error) {
	driver, opts, err := resolveVolumeDriver(driver, driverOpts)
	if err != nil {
		return "", fmt.Errorf("volume create %q: %w", name, err)
	}

	vol, err := e.cli.VolumeCreate(ctx, volume.CreateOptions{
		Name:       name,
		Driver:     driver,
		DriverOpts: opts,
		Labels:     labels,
	})
	if err != nil {
		return "", fmt.Errorf("volume create %q: %w", name, err)
	}

	return vol.Name, nil
}

func resolveVolumeDriver(driver string, opts map[string]string) (string, map[string]string, error) {
	switch driver {
	case "", "local":
		if len(opts) > 0 {
			return "", nil, fmt.Errorf("volume driver %q does not accept driver options", "local")
		}
		return "local", nil, nil
	case "nfs":
		driverOpts, err := nfsVolumeOptions(opts)
		if err != nil {
			return "", nil, err
		}
		return "local", driverOpts, nil
	case "tmpfs":
		driverOpts, err := tmpfsVolumeOptions(opts)
		if err != nil {
			return "", nil, err
		}
		return "local", driverOpts, nil
	default:
		if len(opts) > 0 {
			return "", nil, fmt.Errorf("volume driver %q does not accept driver options", driver)
		}
		return driver, nil, nil
	}
}

func nfsVolumeOptions(opts map[string]string) (map[string]string, error) {
	if err := rejectUnknownOptions("nfs", opts, "addr", "path"); err != nil {
		return nil, err
	}

	addr := opts["addr"]
	if addr == "" {
		return nil, fmt.Errorf("volume driver %q requires option %q", "nfs", "addr")
	}
	if len(addr) > 255 || !nfsAddrPattern.MatchString(addr) {
		return nil, fmt.Errorf("volume driver %q option %q is invalid", "nfs", "addr")
	}

	path := opts["path"]
	if path == "" {
		return nil, fmt.Errorf("volume driver %q requires option %q", "nfs", "path")
	}
	if len(path) > 1024 || !strings.HasPrefix(path, "/") || strings.ContainsAny(path, ", \t\r\n") {
		return nil, fmt.Errorf("volume driver %q option %q is invalid", "nfs", "path")
	}

	return map[string]string{
		"type":   "nfs",
		"o":      "addr=" + addr + ",rw",
		"device": ":" + path,
	}, nil
}

func tmpfsVolumeOptions(opts map[string]string) (map[string]string, error) {
	if err := rejectUnknownOptions("tmpfs", opts, "size"); err != nil {
		return nil, err
	}

	size := opts["size"]
	if size == "" {
		return nil, fmt.Errorf("volume driver %q requires option %q", "tmpfs", "size")
	}
	if !tmpfsSizePattern.MatchString(size) {
		return nil, fmt.Errorf("volume driver %q option %q is invalid", "tmpfs", "size")
	}

	return map[string]string{
		"type":   "tmpfs",
		"device": "tmpfs",
		"o":      "size=" + size,
	}, nil
}

func rejectUnknownOptions(driver string, opts map[string]string, accepted ...string) error {
	unknown := make([]string, 0, len(opts))
	for key := range opts {
		if !slices.Contains(accepted, key) {
			unknown = append(unknown, key)
		}
	}
	if len(unknown) == 0 {
		return nil
	}

	slices.Sort(unknown)
	return fmt.Errorf("unsupported option %q for volume driver %q (accepted: %s)", unknown[0], driver, strings.Join(accepted, ", "))
}

// RemoveVolume removes a Docker volume by name.
func (e *DockerExecutor) RemoveVolume(ctx context.Context, name string, force bool) error {
	users, err := e.volumeContainers(ctx, name)
	if err == nil && len(users) > 0 {
		return fmt.Errorf("volume %q is in use by container(s) %s: stop or remove them before removing the volume", name, strings.Join(users, ", "))
	}

	if err := e.cli.VolumeRemove(ctx, name, force); err != nil {
		if errdefs.IsConflict(err) {
			return fmt.Errorf("volume %q is in use: stop or remove the containers using it before removing the volume", name)
		}
		return fmt.Errorf("volume remove %s: %w", name, err)
	}
	return nil
}

func (e *DockerExecutor) volumeContainers(ctx context.Context, name string) ([]string, error) {
	containers, err := e.cli.ContainerList(ctx, container.ListOptions{All: true})
	if err != nil {
		return nil, err
	}

	var users []string
	for _, c := range containers {
		for _, m := range c.Mounts {
			if m.Type == "volume" && m.Name == name {
				users = append(users, containerDisplayName(c))
				break
			}
		}
	}
	slices.Sort(users)
	return users, nil
}

func containerDisplayName(c container.Summary) string {
	if len(c.Names) > 0 {
		return strings.TrimPrefix(c.Names[0], "/")
	}
	if len(c.ID) > 12 {
		return c.ID[:12]
	}
	return c.ID
}

// InspectVolume inspects a Docker volume and returns its details.
func (e *DockerExecutor) InspectVolume(ctx context.Context, name string) (*VolumeInspectResult, error) {
	vol, err := e.cli.VolumeInspect(ctx, name)
	if err != nil {
		return nil, fmt.Errorf("volume inspect %s: %w", name, err)
	}

	var sizeBytes int64
	if vol.UsageData != nil {
		sizeBytes = vol.UsageData.Size
	}

	return &VolumeInspectResult{
		Name:       vol.Name,
		Driver:     vol.Driver,
		Mountpoint: vol.Mountpoint,
		SizeBytes:  sizeBytes,
		Labels:     vol.Labels,
		CreatedAt:  vol.CreatedAt,
	}, nil
}
