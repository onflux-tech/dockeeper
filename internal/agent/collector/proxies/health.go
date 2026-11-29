package proxies

import (
	"context"
	"errors"
	"net"
	"strings"
	"time"

	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

const upstreamProbeTimeout = 500 * time.Millisecond

type routeHealth func(upstreams []string) string

type probeResult struct {
	address string
	status  string
}

func (c *Collector) routeHealth(ctx context.Context) routeHealth {
	checked := map[string]string{}
	return func(upstreams []string) string {
		if len(upstreams) == 0 {
			return "unknown"
		}

		status := ""
		addresses := make([]string, 0, len(upstreams))
		pending := make([]string, 0, len(upstreams))
		queued := map[string]bool{}
		for _, upstream := range upstreams {
			for _, raw := range strings.Split(upstream, ",") {
				address, ok := upstreamAddress(raw)
				if !ok {
					status = worseStatus(status, "unknown")
					continue
				}
				addresses = append(addresses, address)
				if _, ok := checked[address]; ok || queued[address] {
					continue
				}
				queued[address] = true
				pending = append(pending, address)
			}
		}

		for address, result := range c.probeAddresses(ctx, pending) {
			checked[address] = result
		}
		for _, address := range addresses {
			status = worseStatus(status, checked[address])
		}
		if status == "" {
			return "unknown"
		}
		return status
	}
}

func (c *Collector) probeAddresses(ctx context.Context, addresses []string) map[string]string {
	results := make(map[string]string, len(addresses))
	probes := make(chan probeResult, len(addresses))
	for _, address := range addresses {
		go func(address string) {
			probes <- probeResult{address: address, status: c.probeUpstream(ctx, address)}
		}(address)
	}
	for range addresses {
		result := <-probes
		results[result.address] = result.status
	}
	return results
}

func (c *Collector) probeUpstream(ctx context.Context, address string) string {
	conn, err := c.dial(ctx, "tcp", address)
	if err != nil {
		var dnsErr *net.DNSError
		if errors.As(err, &dnsErr) {
			return "unknown"
		}
		return "degraded"
	}
	_ = conn.Close()
	return "healthy"
}

func upstreamAddress(upstream string) (string, bool) {
	value := strings.TrimSpace(upstream)
	if value == "" {
		return "", false
	}
	scheme := ""
	if index := strings.Index(value, "://"); index >= 0 {
		scheme = strings.ToLower(value[:index])
		value = value[index+3:]
	}
	if scheme != "" && scheme != "http" && scheme != "https" {
		return "", false
	}
	if index := strings.IndexAny(value, "/?#"); index >= 0 {
		value = value[:index]
	}
	if value == "" {
		return "", false
	}
	if host, port, err := net.SplitHostPort(value); err == nil {
		if host == "" || port == "" {
			return "", false
		}
		return net.JoinHostPort(host, port), true
	}
	if strings.Contains(value, ":") {
		return "", false
	}
	switch scheme {
	case "http":
		return net.JoinHostPort(value, "80"), true
	case "https":
		return net.JoinHostPort(value, "443"), true
	}
	return "", false
}

func serverDisabled(options []string, names ...string) bool {
	for _, option := range options {
		for _, name := range names {
			if option == name {
				return true
			}
		}
	}
	return false
}

func worseStatus(current, next string) string {
	if current == "" {
		return next
	}
	if statusRank(next) > statusRank(current) {
		return next
	}
	return current
}

func statusRank(status string) int {
	switch status {
	case "degraded":
		return 2
	case "unknown":
		return 1
	default:
		return 0
	}
}

func instanceStatus(routes []*agentpb.ProxyRouteInfo) string {
	status := "unknown"
	for _, route := range routes {
		switch route.GetStatus() {
		case "degraded":
			return "degraded"
		case "healthy":
			status = "healthy"
		}
	}
	return status
}
