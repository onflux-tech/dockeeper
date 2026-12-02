package proxies

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/onflux-tech/dockeeper/internal/agent/collector"
	agentpb "github.com/onflux-tech/dockeeper/proto/gen/dockeeper/agent/v1"
)

const nginxFixture = `# configuration file /etc/nginx/nginx.conf:
http {
    upstream api_backend {
        server 127.0.0.1:3000;
        server 127.0.0.1:3001;
    }
    server {
        listen 443 ssl;
        server_name app.example.com www.example.com;
        location / {
            proxy_pass http://api_backend;
        }
        location /static {
            proxy_pass http://127.0.0.1:8080;
        }
    }
}
`

const caddyFixture = `{
  "apps": {
    "http": {
      "servers": {
        "srv0": {
          "listen": [":443"],
          "routes": [
            {
              "match": [{"host": ["app.example.com"]}],
              "handle": [{"handler": "reverse_proxy", "upstreams": [{"dial": "127.0.0.1:3000"}]}]
            }
          ]
        }
      }
    }
  }
}`

const haproxyFixture = `global
    daemon

frontend web
    bind *:443 ssl crt /etc/ssl/site.pem
    acl host_app hdr(host) app.example.com
    use_backend app_servers

backend app_servers
    server app1 127.0.0.1:3000 check
`

const envoyFixture = `{
  "configs": [
    {
      "dynamic_route_configs": [
        {
          "route_config": {
            "virtual_hosts": [
              {
                "domains": ["app.example.com"],
                "routes": [
                  {"match": {"prefix": "/api"}, "route": {"cluster": "api_cluster"}}
                ]
              }
            ]
          }
        }
      ]
    }
  ]
}`

func TestParseNginxDump(t *testing.T) {
	routes := parseNginxDump(nginxFixture, healthyRoutes)
	require.Len(t, routes, 2)

	require.Equal(t, []string{"app.example.com", "www.example.com"}, routes[0].Hosts)
	require.Equal(t, []string{"/"}, routes[0].Paths)
	require.Equal(t, []string{"127.0.0.1:3000,127.0.0.1:3001"}, routes[0].Upstreams)
	require.True(t, routes[0].Tls)

	require.Equal(t, []string{"/static"}, routes[1].Paths)
	require.Equal(t, []string{"http://127.0.0.1:8080"}, routes[1].Upstreams)
}

func TestParseNginxDumpRedactsCredentials(t *testing.T) {
	routes := parseNginxDump(`http {
	server {
		server_name secure.example.com;
		location / {
			proxy_pass http://user:secret@10.0.0.5:8080;
		}
	}
}`, healthyRoutes)
	require.Len(t, routes, 1)
	require.Equal(t, []string{"http://10.0.0.5:8080"}, routes[0].Upstreams)
}

func TestRedactUpstream(t *testing.T) {
	require.Equal(t, "http://10.0.0.5:8080", redactUpstream("http://user:pass@10.0.0.5:8080"))
	require.Equal(t, "http://10.0.0.5:8080/path?token=redacted", redactUpstream("http://10.0.0.5:8080/path?token=abc"))
	require.Equal(t, "10.0.0.5:8080", redactUpstream("user:pass@10.0.0.5:8080"))
	require.Equal(t, "127.0.0.1:3000", redactUpstream("127.0.0.1:3000"))
	require.Equal(t, "api_cluster", redactUpstream("api_cluster"))
	require.Equal(t, "http://host:80/x", redactUpstream("http://user:pa%zz@host:80/x?token=abc"))
	require.Equal(t, "host:80", redactUpstream("user:pa%zz@host:80"))
}

func TestParseCaddyJSON(t *testing.T) {
	routes := parseCaddyJSON([]byte(caddyFixture))
	require.Len(t, routes, 1)
	require.Equal(t, "caddy", routes[0].Provider)
	require.Equal(t, []string{"app.example.com"}, routes[0].Hosts)
	require.Equal(t, []string{"127.0.0.1:3000"}, routes[0].Upstreams)
	require.True(t, routes[0].Tls)
}

func TestParseHAProxyConfig(t *testing.T) {
	routes := parseHAProxyConfig(haproxyFixture, healthyRoutes)
	require.Len(t, routes, 1)
	require.Equal(t, "web", routes[0].Name)
	require.Equal(t, []string{"app.example.com"}, routes[0].Hosts)
	require.Equal(t, []string{"127.0.0.1:3000"}, routes[0].Upstreams)
	require.True(t, routes[0].Tls)
}

func TestParseEnvoyConfigDump(t *testing.T) {
	var dump map[string]any
	require.NoError(t, json.Unmarshal([]byte(envoyFixture), &dump))

	routes := parseEnvoyConfigDump(dump)
	require.Len(t, routes, 1)
	require.Equal(t, []string{"app.example.com"}, routes[0].Hosts)
	require.Equal(t, []string{"/api"}, routes[0].Paths)
	require.Equal(t, []string{"api_cluster"}, routes[0].Upstreams)
}

func TestParseTraefik(t *testing.T) {
	routers := []traefikRouter{
		{
			Name:     "api@docker",
			Rule:     "Host(`app.example.com`) && PathPrefix(`/api`)",
			Service:  "api@docker",
			Provider: "docker",
			Status:   "enabled",
			TLS:      map[string]any{},
		},
	}
	services := []traefikService{
		{
			Name:         "api@docker",
			LoadBalancer: &traefikLoadBalancer{Servers: []traefikServer{{URL: "http://127.0.0.1:3000"}}},
		},
	}

	routes := parseTraefik(routers, services)
	require.Len(t, routes, 1)
	require.Equal(t, []string{"app.example.com"}, routes[0].Hosts)
	require.Equal(t, []string{"/api"}, routes[0].Paths)
	require.Equal(t, []string{"http://127.0.0.1:3000"}, routes[0].Upstreams)
	require.True(t, routes[0].Tls)
	require.Equal(t, "healthy", routes[0].Status)
}

func TestCollectorReadsUpstreamsAndMiddlewaresFromTheTraefikAPI(t *testing.T) {
	router := func(name, provider, service string, middlewares ...string) map[string]any {
		return map[string]any{
			"name":        name + "@" + provider,
			"provider":    provider,
			"rule":        "Host(`" + name + ".example.com`)",
			"service":     service,
			"status":      "enabled",
			"middlewares": middlewares,
		}
	}
	balanced := func(name string, urls ...string) map[string]any {
		servers := make([]map[string]string, 0, len(urls))
		for _, url := range urls {
			servers = append(servers, map[string]string{"url": url})
		}
		return map[string]any{"name": name, "loadBalancer": map[string]any{"servers": servers}}
	}
	api := http.NewServeMux()
	api.HandleFunc("/api/http/routers", func(w http.ResponseWriter, _ *http.Request) {
		assert.NoError(t, json.NewEncoder(w).Encode([]map[string]any{
			router("web", "docker", "web", "auth@file", "compress"),
			router("full", "file", "backend@file"),
			router("dashboard", "docker", "api@internal"),
			router("redirect", "docker", "noop@internal", "redirect-to-https@internal"),
			router("canary", "file", "canary"),
			router("cross", "docker", "backend@file"),
		}))
	})
	api.HandleFunc("/api/http/services", func(w http.ResponseWriter, _ *http.Request) {
		assert.NoError(t, json.NewEncoder(w).Encode([]map[string]any{
			balanced("web@docker", "http://172.18.0.5:80", "http://user:secret@172.18.0.6:80"),
			balanced("backend@file", "http://10.0.0.9:8080"),
			{"name": "api@internal"},
			{"name": "noop@internal"},
			{"name": "canary@file", "weighted": map[string]any{}},
			balanced("web@file", "http://10.9.9.9:80"),
		}))
	})
	server := httptest.NewServer(api)
	t.Cleanup(server.Close)

	c := New(
		slog.Default(),
		func() []collector.HostApp { return nil },
		WithTraefikAPIURL(func(context.Context) string { return server.URL }),
	)

	instances, err := c.Collect(context.Background())
	require.NoError(t, err)
	require.Len(t, instances, 1)
	routes := instances[0].Routes
	require.Len(t, routes, 6)
	require.Equal(t, []string{"http://172.18.0.5:80", "http://172.18.0.6:80"}, routes[0].Upstreams)
	require.Equal(t, []string{"auth@file", "compress"}, routes[0].Middlewares)
	require.Equal(t, []string{"http://10.0.0.9:8080"}, routes[1].Upstreams)
	require.Equal(t, []string{"api@internal"}, routes[2].Upstreams)
	require.Empty(t, routes[3].Upstreams)
	require.Equal(t, []string{"redirect-to-https@internal"}, routes[3].Middlewares)
	require.Empty(t, routes[4].Upstreams)
	require.Equal(t, []string{"http://10.0.0.9:8080"}, routes[5].Upstreams)
}

func TestCollectorDetectsNginx(t *testing.T) {
	apps := []collector.HostApp{
		{Name: "nginx.service", Source: "systemd", Unit: "nginx.service"},
	}
	c := New(
		slog.Default(),
		func() []collector.HostApp { return apps },
		WithCommandRunner(func(context.Context, string, ...string) (string, error) {
			return nginxFixture, nil
		}),
	)

	instances, err := c.Collect(context.Background())
	require.NoError(t, err)
	require.Len(t, instances, 1)
	require.Equal(t, "nginx", instances[0].Kind)
	require.Equal(t, "systemd", instances[0].Source)
	require.Len(t, instances[0].Routes, 2)
}

func TestCollectorTraefikFallsBackToLabels(t *testing.T) {
	c := New(
		slog.Default(),
		func() []collector.HostApp { return nil },
		WithTraefikAPIURL(func(context.Context) string { return "http://127.0.0.1:1" }),
		WithTraefikLabelRoutes(func(context.Context) []*agentpb.TraefikRouteInfo {
			return []*agentpb.TraefikRouteInfo{{
				Name:     "app",
				Rule:     "Host(`app.example.com`) && PathPrefix(`/api`)",
				Provider: "docker",
				Status:   "enabled",
				Tls:      true,
			}}
		}),
	)

	instances, err := c.Collect(context.Background())
	require.NoError(t, err)
	require.Len(t, instances, 1)
	require.Equal(t, "traefik", instances[0].Kind)
	require.Equal(t, "healthy", instances[0].Status)
	require.Len(t, instances[0].Routes, 1)
	require.Equal(t, []string{"app.example.com"}, instances[0].Routes[0].Hosts)
	require.Equal(t, []string{"/api"}, instances[0].Routes[0].Paths)
	require.True(t, instances[0].Routes[0].Tls)
}

func TestCollectorTraefikWithoutAPIOrLabelsIsUnknown(t *testing.T) {
	c := New(
		slog.Default(),
		func() []collector.HostApp { return nil },
		WithTraefikAPIURL(func(context.Context) string { return "http://127.0.0.1:1" }),
	)

	instances, err := c.Collect(context.Background())
	require.NoError(t, err)
	require.Len(t, instances, 1)
	require.Equal(t, "unknown", instances[0].Status)
	require.Empty(t, instances[0].Routes)
}

func TestUpstreamAddress(t *testing.T) {
	tests := []struct {
		upstream string
		address  string
		ok       bool
	}{
		{"127.0.0.1:3000", "127.0.0.1:3000", true},
		{"http://127.0.0.1:8080", "127.0.0.1:8080", true},
		{"https://app.example.com", "app.example.com:443", true},
		{"http://app", "app:80", true},
		{"http://127.0.0.1:8080/path?token=x", "127.0.0.1:8080", true},
		{"[::1]:8080", "[::1]:8080", true},
		{"http://[::1]", "", false},
		{"grpc://127.0.0.1:5000", "", false},
		{"unix:/var/run/app.sock", "", false},
		{"api_cluster", "", false},
		{"", "", false},
	}
	for _, test := range tests {
		address, ok := upstreamAddress(test.upstream)
		require.Equal(t, test.ok, ok, test.upstream)
		require.Equal(t, test.address, address, test.upstream)
	}
}

func TestProbeUpstream(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer func() { _ = listener.Close() }()
	address := listener.Addr().String()

	c := New(slog.Default(), nil)
	require.Equal(t, "healthy", c.probeUpstream(context.Background(), address))

	require.NoError(t, listener.Close())
	require.Equal(t, "degraded", c.probeUpstream(context.Background(), address))
}

func TestProbeUpstreamDNSFailureIsUnknown(t *testing.T) {
	c := New(slog.Default(), nil)
	c.dial = func(context.Context, string, string) (net.Conn, error) {
		return nil, &net.OpError{
			Op:  "dial",
			Net: "tcp",
			Err: &net.DNSError{Err: "no such host", Name: "app", IsTimeout: true},
		}
	}
	require.Equal(t, "unknown", c.probeUpstream(context.Background(), "app:80"))
}

func TestProbeUpstreamDialErrorIsDegraded(t *testing.T) {
	c := New(slog.Default(), nil)
	c.dial = func(context.Context, string, string) (net.Conn, error) {
		return nil, errors.New("connection refused")
	}
	require.Equal(t, "degraded", c.probeUpstream(context.Background(), "127.0.0.1:1"))
}

func TestRouteHealthWorst(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer func() { _ = listener.Close() }()

	health := New(slog.Default(), nil).routeHealth(context.Background())
	live := listener.Addr().String()

	require.Equal(t, "healthy", health([]string{live}))
	require.Equal(t, "degraded", health([]string{live, "127.0.0.1:1"}))
	require.Equal(t, "degraded", health([]string{live + ",127.0.0.1:1"}))
	require.Equal(t, "unknown", health([]string{"unix:/var/run/app.sock"}))
	require.Equal(t, "unknown", health(nil))
}

func TestInstanceStatus(t *testing.T) {
	require.Equal(t, "unknown", instanceStatus(nil))
	require.Equal(t, "healthy", instanceStatus([]*agentpb.ProxyRouteInfo{{Status: "healthy"}}))
	require.Equal(t, "healthy", instanceStatus([]*agentpb.ProxyRouteInfo{
		{Status: "healthy"},
		{Status: "unknown"},
	}))
	require.Equal(t, "degraded", instanceStatus([]*agentpb.ProxyRouteInfo{
		{Status: "unknown"},
		{Status: "degraded"},
	}))
	require.Equal(t, "unknown", instanceStatus([]*agentpb.ProxyRouteInfo{{Status: "unknown"}}))
}

func healthyRoutes([]string) string { return "healthy" }

func TestParseNginxDumpUsesRouteHealth(t *testing.T) {
	routes := parseNginxDump(nginxFixture, func(upstreams []string) string {
		require.NotEmpty(t, upstreams)
		return "degraded"
	})
	require.Len(t, routes, 2)
	require.Equal(t, "degraded", routes[0].Status)
	require.Equal(t, "degraded", routes[1].Status)
}

func TestParseNginxDumpServerRouteUsesRouteHealth(t *testing.T) {
	routes := parseNginxDump(`http {
		server {
			listen 80;
			server_name bare.example.com;
		}
	}`, func(upstreams []string) string {
		require.Empty(t, upstreams)
		return "unknown"
	})
	require.Len(t, routes, 1)
	require.Equal(t, "unknown", routes[0].Status)
}

func TestParseNginxDumpSkipsDisabledUpstreamMembers(t *testing.T) {
	routes := parseNginxDump(`http {
		upstream api {
			server 127.0.0.1:3000;
			server 127.0.0.1:3001 backup;
			server 127.0.0.1:3002 down;
		}
		server {
			server_name app.example.com;
			location / {
				proxy_pass http://api;
			}
		}
	}`, healthyRoutes)
	require.Len(t, routes, 1)
	require.Equal(t, []string{"127.0.0.1:3000"}, routes[0].Upstreams)
}

func TestParseNginxDumpEmptyUpstreamKeepsRouteUnknown(t *testing.T) {
	routes := parseNginxDump(`http {
		upstream api {
			server 127.0.0.1:3001 backup;
		}
		server {
			server_name app.example.com;
			location / {
				proxy_pass http://api;
			}
		}
	}`, func(upstreams []string) string {
		require.Empty(t, upstreams)
		return "unknown"
	})
	require.Len(t, routes, 1)
	require.Empty(t, routes[0].Upstreams)
	require.Equal(t, "unknown", routes[0].Status)
}

func TestCollectorNginxRouteHealth(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer func() { _ = listener.Close() }()
	port := listener.Addr().(*net.TCPAddr).Port

	dump := fmt.Sprintf(`http {
		server {
			server_name app.example.com;
			location / {
				proxy_pass http://127.0.0.1:%d;
			}
		}
	}`, port)

	apps := []collector.HostApp{
		{Name: "nginx.service", Source: "systemd", Unit: "nginx.service"},
	}
	c := New(
		slog.Default(),
		func() []collector.HostApp { return apps },
		WithCommandRunner(func(context.Context, string, ...string) (string, error) {
			return dump, nil
		}),
	)

	instances, err := c.Collect(context.Background())
	require.NoError(t, err)
	require.Len(t, instances, 1)
	require.Equal(t, "healthy", instances[0].Status)
	require.Equal(t, "healthy", instances[0].Routes[0].Status)

	require.NoError(t, listener.Close())

	instances, err = c.Collect(context.Background())
	require.NoError(t, err)
	require.Equal(t, "degraded", instances[0].Status)
	require.Equal(t, "degraded", instances[0].Routes[0].Status)
}

func TestParseHAProxyConfigUsesRouteHealth(t *testing.T) {
	routes := parseHAProxyConfig(haproxyFixture, func(upstreams []string) string {
		require.Equal(t, []string{"127.0.0.1:3000"}, upstreams)
		return "degraded"
	})
	require.Len(t, routes, 1)
	require.Equal(t, "degraded", routes[0].Status)
}

func TestParseHAProxyConfigSkipsDisabledServers(t *testing.T) {
	config := `frontend web
    bind *:80
    default_backend app

backend app
    server app1 127.0.0.1:3000
    server app2 127.0.0.1:3001 backup
    server app3 127.0.0.1:3002 disabled
`
	routes := parseHAProxyConfig(config, healthyRoutes)
	require.Len(t, routes, 1)
	require.Equal(t, []string{"127.0.0.1:3000"}, routes[0].Upstreams)
}

func TestParseHAProxyConfigDisabledBackendKeepsRouteUnknown(t *testing.T) {
	config := `frontend web
    bind *:80
    default_backend app

backend app
    server app1 127.0.0.1:3001 disabled
`
	routes := parseHAProxyConfig(config, func(upstreams []string) string {
		require.Empty(t, upstreams)
		return "unknown"
	})
	require.Len(t, routes, 1)
	require.Empty(t, routes[0].Upstreams)
	require.Equal(t, "unknown", routes[0].Status)
}

func TestParseHAProxyConfigSkipsListenWithoutServers(t *testing.T) {
	config := `listen stats
    bind *:8404
    stats enable
`
	routes := parseHAProxyConfig(config, healthyRoutes)
	require.Empty(t, routes)
}

func TestCollectorHAProxyRouteHealth(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer func() { _ = listener.Close() }()
	port := listener.Addr().(*net.TCPAddr).Port

	path := filepath.Join(t.TempDir(), "haproxy.cfg")
	config := fmt.Sprintf(`frontend web
    bind *:80
    default_backend app

backend app
    server app1 127.0.0.1:%d
`, port)
	require.NoError(t, os.WriteFile(path, []byte(config), 0o644))

	apps := []collector.HostApp{
		{Name: "haproxy.service", Source: "systemd", Unit: "haproxy.service"},
	}
	var validated string
	c := New(
		slog.Default(),
		func() []collector.HostApp { return apps },
		WithCommandRunner(func(_ context.Context, _ string, args ...string) (string, error) {
			validated = strings.Join(args, " ")
			return "", nil
		}),
		WithHAProxyConfigPath(path),
	)

	instances, err := c.Collect(context.Background())
	require.NoError(t, err)
	require.Len(t, instances, 1)
	require.Equal(t, path, instances[0].ConfigPath)
	require.Contains(t, validated, path)
	require.Equal(t, "healthy", instances[0].Status)
	require.Equal(t, "healthy", instances[0].Routes[0].Status)

	require.NoError(t, listener.Close())

	instances, err = c.Collect(context.Background())
	require.NoError(t, err)
	require.Equal(t, "degraded", instances[0].Status)
	require.Equal(t, "degraded", instances[0].Routes[0].Status)
}
