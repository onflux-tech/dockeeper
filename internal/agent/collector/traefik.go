package collector

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/api/types/swarm"
	dockerclient "github.com/docker/docker/client"
	"google.golang.org/protobuf/proto"

	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

const traefikInterval = 60 * time.Second

// traefikRouter represents a router from the Traefik API v2.
type traefikRouter struct {
	Name        string    `json:"name"`
	Rule        string    `json:"rule"`
	Service     string    `json:"service"`
	EntryPoints []string  `json:"entryPoints"`
	TLS         *struct{} `json:"tls,omitempty"`
	Middlewares []string  `json:"middlewares"`
	Provider    string    `json:"provider"`
	Status      string    `json:"status"`
}

// TraefikCollector periodically reads Traefik routes and reports them to the
// manager via gRPC. It first tries the Traefik API, then falls back to
// Docker labels. If Traefik is not detected, it silently does nothing.
type TraefikCollector struct {
	orch         OrchestratorClient
	client       agentpb.AgentTraefikServiceClient
	serverID     string
	logger       *slog.Logger
	gate         *ConnectionGate
	lastHash     [32]byte
	hashSet      bool
	apiURL       string // cached Traefik API base URL
	detected     bool
	checkedAt    time.Time
	onServerGone func(error) // called when the manager rejects the agent connection
}

// NewTraefikCollector creates a new Traefik collector.
func NewTraefikCollector(
	orch OrchestratorClient,
	client agentpb.AgentTraefikServiceClient,
	serverID string,
	gate *ConnectionGate,
	logger *slog.Logger,
) *TraefikCollector {
	return &TraefikCollector{
		orch:     orch,
		client:   client,
		serverID: serverID,
		logger:   logger,
		gate:     gate,
	}
}

// SetServerGoneCallback sets the function called when the manager rejects the
// agent connection, either for stale certificates or a deleted server.
func (t *TraefikCollector) SetServerGoneCallback(fn func(error)) {
	t.onServerGone = fn
}

// Run starts the periodic collection loop. It blocks until ctx is cancelled.
func (t *TraefikCollector) Run(ctx context.Context) {
	t.collect(ctx)

	ticker := time.NewTicker(traefikInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			t.collect(ctx)
		}
	}
}

func (t *TraefikCollector) collect(ctx context.Context) {
	if !t.gate.Allow() {
		return
	}

	// Re-check for Traefik every 5 minutes.
	if time.Since(t.checkedAt) > 5*time.Minute {
		if t.detectTraefik(ctx) {
			t.checkedAt = time.Now()
		}
	}

	if !t.detected {
		return
	}

	routes, err := t.fetchRoutes(ctx)
	if err != nil {
		t.logger.Debug("traefik: fetch routes failed", "error", err)
		return
	}

	routes = filterRoutes(routes)

	req := &agentpb.ReportTraefikRoutesRequest{
		ServerId: t.serverID,
		Routes:   routes,
	}

	if !t.changed(req) {
		return
	}

	resp, err := t.client.ReportTraefikRoutes(ctx, req)
	if err != nil {
		t.gate.Failed()
		if (IsAuthError(err) || IsServerDeleted(err)) && t.onServerGone != nil {
			t.logger.Warn("traefik: manager rejected the agent connection", "error", err)
			t.onServerGone(err)
			return
		}
		t.logger.Error("traefik: report routes failed", "error", err)
		return
	}
	t.gate.Succeeded()
	t.logger.Info("traefik: routes reported", "count", resp.GetReceivedCount())
}

// detectTraefik checks if a Traefik container is running via Docker.
func (t *TraefikCollector) detectTraefik(ctx context.Context) bool {
	if !t.gate.Allow() {
		return false
	}

	containers, err := t.orch.ListContainerSummaries(ctx)
	if err != nil {
		t.detected = false
		return true
	}

	for _, c := range containers {
		img := strings.ToLower(c.GetImage())
		if strings.Contains(img, "traefik") {
			t.detected = true
			// Try to find the API port from container info.
			t.apiURL = t.resolveAPIURL(ctx, c)
			t.logger.Info("traefik: detected", "container", c.GetName(), "api", t.apiURL)
			return true
		}
	}

	t.detected = false
	t.apiURL = ""
	return true
}

// resolveAPIURL attempts to determine the Traefik API URL from container ports.
// It checks host-mapped ports first, then falls back to the container IP (useful
// in Docker Swarm where port 8080 is often not published to the host).
func (t *TraefikCollector) resolveAPIURL(ctx context.Context, c *agentpb.ContainerInfo) string {
	// Try to parse ports from JSON to find 8080 mapping.
	if portsJSON := c.GetPortsJson(); portsJSON != "" {
		var ports []map[string]any
		if err := json.Unmarshal([]byte(portsJSON), &ports); err == nil {
			for _, p := range ports {
				privatePort, _ := p["PrivatePort"].(float64)
				publicPort, _ := p["PublicPort"].(float64)
				if int(privatePort) == 8080 && int(publicPort) != 0 {
					return fmt.Sprintf("http://127.0.0.1:%d", int(publicPort))
				}
			}
		}
	}

	// Try to get container IP from Docker inspect (works in Swarm overlay networks).
	if ip := t.resolveContainerIP(ctx, c.GetContainerId()); ip != "" {
		return fmt.Sprintf("http://%s:8080", ip)
	}

	// Default: Traefik API typically on 8080.
	return "http://127.0.0.1:8080"
}

func DetectTraefikAPIURL(ctx context.Context, orch OrchestratorClient, logger *slog.Logger) string {
	if orch == nil {
		return ""
	}

	containers, err := orch.ListContainerSummaries(ctx)
	if err != nil {
		return ""
	}

	for _, c := range containers {
		if !strings.Contains(strings.ToLower(c.GetImage()), "traefik") {
			continue
		}
		if portsJSON := c.GetPortsJson(); portsJSON != "" {
			var ports []map[string]any
			if err := json.Unmarshal([]byte(portsJSON), &ports); err == nil {
				for _, p := range ports {
					privatePort, _ := p["PrivatePort"].(float64)
					publicPort, _ := p["PublicPort"].(float64)
					if int(privatePort) == 8080 && int(publicPort) != 0 {
						return fmt.Sprintf("http://127.0.0.1:%d", int(publicPort))
					}
				}
			}
		}
		if ip := containerIP(ctx, orch, logger, c.GetContainerId()); ip != "" {
			return fmt.Sprintf("http://%s:8080", ip)
		}
		return "http://127.0.0.1:8080"
	}

	return ""
}

func containerIP(ctx context.Context, orch OrchestratorClient, logger *slog.Logger, containerID string) string {
	if containerID == "" {
		return ""
	}

	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	info, err := orch.InspectContainer(ctx, containerID)
	if err != nil {
		logger.Debug("traefik: inspect container failed", "container", containerID, "error", err)
		return ""
	}

	var networks map[string]struct {
		IPAddress string `json:"IPAddress"`
	}
	if err := json.Unmarshal([]byte(info.GetNetworksJson()), &networks); err != nil {
		logger.Debug("traefik: parse container networks failed", "container", containerID, "error", err)
		return ""
	}

	for _, network := range networks {
		if network.IPAddress != "" {
			return network.IPAddress
		}
	}
	return ""
}

func (t *TraefikCollector) resolveContainerIP(ctx context.Context, containerID string) string {
	return containerIP(ctx, t.orch, t.logger, containerID)
}

// fetchRoutes tries the Traefik API first, then falls back to Docker labels.
func (t *TraefikCollector) fetchRoutes(ctx context.Context) ([]*agentpb.TraefikRouteInfo, error) {
	routes, err := t.fetchFromAPI(ctx)
	if err == nil {
		return routes, nil
	}

	t.logger.Debug("traefik: API unavailable, trying Docker labels", "error", err)
	return t.fetchFromLabels(ctx)
}

// fetchFromAPI reads routers from the Traefik API v2.
func (t *TraefikCollector) fetchFromAPI(ctx context.Context) ([]*agentpb.TraefikRouteInfo, error) {
	url := t.apiURL + "/api/http/routers"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("traefik API returned %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 5<<20)) // 5 MB limit
	if err != nil {
		return nil, err
	}

	var routers []traefikRouter
	if err := json.Unmarshal(body, &routers); err != nil {
		return nil, fmt.Errorf("parse routers: %w", err)
	}

	routes := make([]*agentpb.TraefikRouteInfo, 0, len(routers))
	for _, r := range routers {
		routes = append(routes, &agentpb.TraefikRouteInfo{
			Name:        r.Name,
			Rule:        r.Rule,
			Service:     r.Service,
			Entrypoints: r.EntryPoints,
			Tls:         r.TLS != nil,
			Middlewares: r.Middlewares,
			Provider:    r.Provider,
			Status:      r.Status,
		})
	}

	return routes, nil
}

// fetchFromLabels reads Traefik routing info from Docker container labels.
// In Swarm mode, container labels may be empty so we also check Swarm service labels.
func (t *TraefikCollector) fetchFromLabels(ctx context.Context) ([]*agentpb.TraefikRouteInfo, error) {
	routeMap := make(map[string]*agentpb.TraefikRouteInfo)

	// First, try container labels (works for standalone Docker).
	containers, err := t.orch.ListContainers(ctx)
	if err == nil {
		for _, c := range containers {
			t.parseLabelsInto(c.GetLabelsJson(), routeMap)
		}
	}

	// In Swarm mode, labels live on the service spec, not the container.
	// If we found nothing from containers, try Swarm services.
	if len(routeMap) == 0 {
		t.parseSwarmServiceLabels(ctx, routeMap)
	}

	routes := make([]*agentpb.TraefikRouteInfo, 0, len(routeMap))
	for _, r := range routeMap {
		if r.Rule != "" {
			routes = append(routes, r)
		}
	}

	return routes, nil
}

// parseLabelsInto extracts Traefik router labels from a JSON labels string.
func (t *TraefikCollector) parseLabelsInto(labelsJSON string, routeMap map[string]*agentpb.TraefikRouteInfo) {
	parseTraefikLabels(labelsJSON, routeMap)
}

func parseTraefikLabels(labelsJSON string, routeMap map[string]*agentpb.TraefikRouteInfo) {
	if labelsJSON == "" {
		return
	}

	var labels map[string]string
	if err := json.Unmarshal([]byte(labelsJSON), &labels); err != nil {
		return
	}

	for key, val := range labels {
		if !strings.HasPrefix(key, "traefik.http.routers.") {
			continue
		}

		parts := strings.SplitN(key, ".", 5)
		if len(parts) < 5 {
			continue
		}
		routerName := parts[3]
		field := parts[4]

		route, ok := routeMap[routerName]
		if !ok {
			route = &agentpb.TraefikRouteInfo{
				Name:     routerName,
				Provider: "docker",
				Status:   "enabled",
			}
			routeMap[routerName] = route
		}

		switch field {
		case "rule":
			route.Rule = val
		case "service":
			route.Service = val
		case "entrypoints":
			route.Entrypoints = strings.Split(val, ",")
		case "tls":
			route.Tls = val == "true" || val == ""
		case "tls.certresolver":
			route.Tls = true
		case "middlewares":
			route.Middlewares = strings.Split(val, ",")
		}
	}
}

// parseSwarmServiceLabels reads Traefik labels from Docker Swarm services.
func (t *TraefikCollector) parseSwarmServiceLabels(ctx context.Context, routeMap map[string]*agentpb.TraefikRouteInfo) {
	collectSwarmTraefikLabels(ctx, t.logger, routeMap)
}

func collectSwarmTraefikLabels(ctx context.Context, logger *slog.Logger, routeMap map[string]*agentpb.TraefikRouteInfo) {
	cli, err := dockerclient.NewClientWithOpts(dockerclient.FromEnv, dockerclient.WithAPIVersionNegotiation())
	if err != nil {
		return
	}
	defer func() { _ = cli.Close() }()

	services, err := cli.ServiceList(ctx, swarm.ServiceListOptions{
		Filters: filters.NewArgs(filters.Arg("label", "traefik.enable=true")),
	})
	if err != nil {
		logger.Debug("traefik: failed to list Swarm services", "error", err)
		return
	}

	for _, svc := range services {
		labelsJSON, _ := json.Marshal(svc.Spec.Labels)
		parseTraefikLabels(string(labelsJSON), routeMap)
	}
}

// TraefikLabelRoutes reads Traefik router labels from containers and, when that
// yields nothing, from Swarm services. It is the fallback used when the Traefik
// API is not reachable, e.g. a Swarm deployment without the API port published.
func TraefikLabelRoutes(ctx context.Context, orch OrchestratorClient, logger *slog.Logger) []*agentpb.TraefikRouteInfo {
	routeMap := make(map[string]*agentpb.TraefikRouteInfo)

	if orch != nil {
		if containers, err := orch.ListContainers(ctx); err == nil {
			for _, c := range containers {
				parseTraefikLabels(c.GetLabelsJson(), routeMap)
			}
		}
	}
	if len(routeMap) == 0 {
		collectSwarmTraefikLabels(ctx, logger, routeMap)
	}

	routes := make([]*agentpb.TraefikRouteInfo, 0, len(routeMap))
	for _, r := range routeMap {
		if r.Rule != "" {
			routes = append(routes, r)
		}
	}
	return filterRoutes(routes)
}

// filterRoutes removes internal/catch-all routes that are not useful to display.
func filterRoutes(routes []*agentpb.TraefikRouteInfo) []*agentpb.TraefikRouteInfo {
	filtered := make([]*agentpb.TraefikRouteInfo, 0, len(routes))
	for _, r := range routes {
		rule := strings.ToLower(r.Rule)
		// Skip catch-all hostregexp rules (e.g. HostRegexp(`{host:.+}`))
		if strings.Contains(rule, "hostregexp") && strings.Contains(rule, ".+") {
			continue
		}
		// Skip Traefik internal routers (e.g. api@internal, ping@internal)
		if strings.HasSuffix(r.Name, "@internal") {
			continue
		}
		filtered = append(filtered, r)
	}
	return filtered
}

// changed returns true if the data has changed since last report.
func (t *TraefikCollector) changed(msg proto.Message) bool {
	data, err := proto.Marshal(msg)
	if err != nil {
		return true
	}

	h := sha256.Sum256(data)
	if t.hashSet && t.lastHash == h {
		return false
	}
	t.lastHash = h
	t.hashSet = true
	return true
}
