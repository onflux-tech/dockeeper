import { describe, expect, it } from "vitest";
import type {
	ContainerRecord,
	HealthCheckRecord,
	HostAppRecord,
	ProxyInstanceRecord,
	ProxyRouteRecord,
} from "@/types/pocketbase";
import {
	buildRouteRows,
	instanceKey,
	instanceState,
	openSiteUrl,
	parseUpstreams,
	resolveUpstreams,
	routeCheck,
	routeKeys,
	routeLabel,
	routeStatus,
	sortProblemsFirst,
	unitLabel,
	type ResolvedUpstream,
	type RouteRow,
	type UpstreamSources,
} from "../proxy-routes";

let sequence = 0;

function nextId(prefix: string) {
	sequence += 1;
	return `${prefix}-${sequence}`;
}

function makeContainer(overrides: Partial<ContainerRecord> & { name: string }): ContainerRecord {
	return {
		id: nextId("c"),
		server: "srv-1",
		status: "running",
		ports: null,
		networks: null,
		compose_service: "",
		...overrides,
	} as ContainerRecord;
}

function makeHostApp(overrides: Partial<HostAppRecord> & { name: string }): HostAppRecord {
	return {
		id: nextId("h"),
		server: "srv-1",
		source: "systemd",
		status: "running",
		ports: [],
		...overrides,
	} as HostAppRecord;
}

function makeInstance(overrides: Partial<ProxyInstanceRecord> = {}): ProxyInstanceRecord {
	return {
		id: nextId("i"),
		server: "srv-1",
		kind: "nginx",
		source: "systemd",
		app: "nginx.service",
		version: "",
		config_path: "/etc/nginx/nginx.conf",
		admin_url: "",
		status: "healthy",
		app_state: "running",
		last_seen: "2026-12-02T10:00:00Z",
		...overrides,
	} as ProxyInstanceRecord;
}

function makeRoute(overrides: Partial<ProxyRouteRecord> = {}): ProxyRouteRecord {
	return {
		id: nextId("r"),
		instance: "i-1",
		server: "srv-1",
		name: "shop",
		hosts: ["shop.example.test"],
		paths: ["/"],
		upstreams: [],
		tls: true,
		middlewares: [],
		status: "healthy",
		provider: "nginx",
		...overrides,
	} as ProxyRouteRecord;
}

function makeCheck(overrides: Partial<HealthCheckRecord>): HealthCheckRecord {
	return {
		id: nextId("k"),
		name: "check",
		server: "srv-1",
		container: "",
		target_type: "container",
		app_source: "systemd",
		app_name: "",
		check_type: "http",
		enabled: true,
		status: "healthy",
		consecutive_failures: 0,
		last_success_ms: 0,
		last_status_code: 0,
		...overrides,
	} as HealthCheckRecord;
}

function sources(overrides: Partial<UpstreamSources> = {}): UpstreamSources {
	return {
		containers: [],
		hostApps: [],
		containersKnown: true,
		hostAppsKnown: true,
		...overrides,
	};
}

function raw(rawToken: string): ResolvedUpstream {
	return {
		kind: "raw",
		raw: rawToken,
		label: rawToken,
		port: null,
		targetPort: null,
		container: undefined,
		hostApp: undefined,
	};
}

describe("parseUpstreams", () => {
	it("reads the host and the port from a full URL", () => {
		expect(parseUpstreams(["http://172.18.0.5:80"])).toEqual([
			{ raw: "http://172.18.0.5:80", host: "172.18.0.5", port: 80, resolvable: true },
		]);
	});

	it("reads host:port and host-only tokens", () => {
		const [withPort, withoutPort] = parseUpstreams(["app-web:3000", "app-web"]);
		expect(withPort).toMatchObject({ host: "app-web", port: 3000 });
		expect(withoutPort).toMatchObject({ host: "app-web", port: null });
	});

	it("splits a collapsed nginx group on commas and drops blanks", () => {
		const parsed = parseUpstreams(["10.0.0.1:8080, 10.0.0.2:8080,, "]);
		expect(parsed.map((item) => item.host)).toEqual(["10.0.0.1", "10.0.0.2"]);
	});

	it("drops path, query and fragment", () => {
		expect(parseUpstreams(["http://app:3000/api/v1?x=1#top"])[0]).toMatchObject({
			host: "app",
			port: 3000,
		});
	});

	it("drops userinfo", () => {
		expect(parseUpstreams(["http://user:secret@app:3000"])[0]).toMatchObject({
			host: "app",
			port: 3000,
		});
	});

	it("reads bracketed IPv6 hosts", () => {
		expect(parseUpstreams(["http://[::1]:8080/"])[0]).toMatchObject({ host: "::1", port: 8080 });
	});

	it("lowercases the host", () => {
		expect(parseUpstreams(["App-Web:80"])[0]?.host).toBe("app-web");
	});

	it("marks unix sockets and variables as not resolvable", () => {
		const parsed = parseUpstreams(["unix:/run/app.sock", "$backend", "http://$upstream:80"]);
		expect(parsed.every((item) => !item.resolvable)).toBe(true);
		expect(parsed.map((item) => item.raw)).toEqual([
			"unix:/run/app.sock",
			"$backend",
			"http://$upstream:80",
		]);
	});

	it("keeps a Traefik internal service as text instead of reading it as a host", () => {
		expect(parseUpstreams(["api@internal"])).toEqual([
			{ raw: "api@internal", host: "", port: null, resolvable: false },
		]);
	});

	it("tolerates null and undefined", () => {
		expect(parseUpstreams(null)).toEqual([]);
		expect(parseUpstreams(undefined)).toEqual([]);
	});
});

describe("resolveUpstreams", () => {
	it("matches a container by name, ignoring case and a leading slash", () => {
		const container = makeContainer({ name: "/App-Web" });
		const [resolved] = resolveUpstreams(
			parseUpstreams(["http://app-web:3000"]),
			sources({ containers: [container] }),
		);

		expect(resolved).toMatchObject({
			kind: "container",
			label: "App-Web",
			port: 3000,
			targetPort: 3000,
		});
		expect(resolved?.container).toBe(container);
	});

	it("strips the leading slash from the label", () => {
		const [resolved] = resolveUpstreams(
			parseUpstreams(["app-web:3000"]),
			sources({ containers: [makeContainer({ name: "/app-web" })] }),
		);
		expect(resolved?.label).toBe("app-web");
	});

	it("matches a compose service and prefers a running container", () => {
		const stopped = makeContainer({
			name: "stack-api-1",
			compose_service: "api",
			status: "exited",
		});
		const running = makeContainer({ name: "stack-api-2", compose_service: "api" });
		const [resolved] = resolveUpstreams(
			parseUpstreams(["api:8000"]),
			sources({ containers: [stopped, running] }),
		);

		expect(resolved?.container).toBe(running);
		expect(resolved?.label).toBe("stack-api-2");
	});

	it("matches a container IPv4 from the inspected networks", () => {
		const container = makeContainer({
			name: "worker",
			networks: { bridge: { IPAddress: "172.18.0.9" }, other: { IPAddress: "" } },
		});
		const [resolved] = resolveUpstreams(
			parseUpstreams(["http://172.18.0.9:80"]),
			sources({ containers: [container] }),
		);

		expect(resolved).toMatchObject({ kind: "container", label: "worker", targetPort: 80 });
	});

	it("matches a local address and a published port in the summary form and targets the private port", () => {
		const container = makeContainer({
			name: "web",
			ports: [{ PrivatePort: 80, PublicPort: 3000, Type: "tcp" }],
		});
		const [resolved] = resolveUpstreams(
			parseUpstreams(["http://127.0.0.1:3000"]),
			sources({ containers: [container] }),
		);

		expect(resolved).toMatchObject({
			kind: "container",
			label: "web",
			port: 3000,
			targetPort: 80,
		});
	});

	it("matches a published port in the inspect form and targets the private port", () => {
		const container = makeContainer({
			name: "web",
			ports: { "80/tcp": [{ HostIp: "0.0.0.0", HostPort: "3000" }], "443/tcp": null },
		});
		const [resolved] = resolveUpstreams(
			parseUpstreams(["localhost:3000"]),
			sources({ containers: [container] }),
		);

		expect(resolved).toMatchObject({ kind: "container", targetPort: 80 });
	});

	it("reads ports serialized as a JSON string", () => {
		const container = makeContainer({
			name: "web",
			ports: JSON.stringify({ "8080/tcp": [{ HostPort: "9000" }] }),
		});
		const [resolved] = resolveUpstreams(
			parseUpstreams(["127.0.0.1:9000"]),
			sources({ containers: [container] }),
		);

		expect(resolved).toMatchObject({ kind: "container", targetPort: 8080 });
	});

	it("matches a local address and a host app listening on the port", () => {
		const hostApp = makeHostApp({ name: "api.service", ports: [8081] });
		const [resolved] = resolveUpstreams(
			parseUpstreams(["127.0.0.1:8081"]),
			sources({ hostApps: [hostApp] }),
		);

		expect(resolved).toMatchObject({
			kind: "host_app",
			label: "api",
			port: 8081,
			targetPort: 8081,
		});
		expect(resolved?.hostApp).toBe(hostApp);
	});

	it("keeps the unit name for host apps that are not systemd units", () => {
		const [resolved] = resolveUpstreams(
			parseUpstreams(["127.0.0.1:3100"]),
			sources({ hostApps: [makeHostApp({ name: "worker", source: "pm2", ports: [3100] })] }),
		);
		expect(resolved?.label).toBe("worker");
	});

	it("prefers the container name over an IP match and over a host app", () => {
		const byName = makeContainer({ name: "172.18.0.5" });
		const byIp = makeContainer({
			name: "other",
			networks: { bridge: { IPAddress: "172.18.0.5" } },
		});
		const [resolved] = resolveUpstreams(
			parseUpstreams(["172.18.0.5:80"]),
			sources({ containers: [byIp, byName], hostApps: [makeHostApp({ name: "x", ports: [80] })] }),
		);
		expect(resolved?.container).toBe(byName);
	});

	it("prefers a container published port over a host app port", () => {
		const container = makeContainer({
			name: "web",
			ports: [{ PrivatePort: 80, PublicPort: 8080, Type: "tcp" }],
		});
		const hostApp = makeHostApp({ name: "relay.service", ports: [8080] });
		const [resolved] = resolveUpstreams(
			parseUpstreams(["127.0.0.1:8080"]),
			sources({ containers: [container], hostApps: [hostApp] }),
		);
		expect(resolved?.kind).toBe("container");
	});

	it("breaks ties alphabetically by name", () => {
		const beta = makeContainer({ name: "beta", compose_service: "api" });
		const alpha = makeContainer({ name: "alpha", compose_service: "api" });
		const [resolved] = resolveUpstreams(
			parseUpstreams(["api:80"]),
			sources({ containers: [beta, alpha] }),
		);
		expect(resolved?.container).toBe(alpha);
	});

	it("keeps unknown upstreams as the original token", () => {
		const [resolved] = resolveUpstreams(parseUpstreams(["http://unknown-host:9999/x"]), sources());
		expect(resolved).toMatchObject({
			kind: "raw",
			label: "http://unknown-host:9999/x",
			targetPort: null,
		});
	});

	it("keeps unix sockets and variables raw", () => {
		const resolved = resolveUpstreams(parseUpstreams(["unix:/run/a.sock", "$pool"]), sources());
		expect(resolved.map((item) => item.kind)).toEqual(["raw", "raw"]);
	});

	it("does not resolve containers when they are not known", () => {
		const container = makeContainer({ name: "app-web" });
		const [resolved] = resolveUpstreams(
			parseUpstreams(["app-web:3000"]),
			sources({ containers: [container], containersKnown: false }),
		);
		expect(resolved?.kind).toBe("raw");
	});

	it("does not resolve host apps when they are not known", () => {
		const hostApp = makeHostApp({ name: "api.service", ports: [8081] });
		const [resolved] = resolveUpstreams(
			parseUpstreams(["127.0.0.1:8081"]),
			sources({ hostApps: [hostApp], hostAppsKnown: false }),
		);
		expect(resolved?.kind).toBe("raw");
	});

	it("does not match a host app without a port in the upstream", () => {
		const [resolved] = resolveUpstreams(
			parseUpstreams(["127.0.0.1"]),
			sources({ hostApps: [makeHostApp({ name: "api.service", ports: [80] })] }),
		);
		expect(resolved?.kind).toBe("raw");
	});

	it("resolves each token of a group on its own", () => {
		const container = makeContainer({ name: "web-1" });
		const resolved = resolveUpstreams(
			parseUpstreams(["web-1:80, 10.9.9.9:80"]),
			sources({ containers: [container] }),
		);
		expect(resolved.map((item) => item.kind)).toEqual(["container", "raw"]);
	});
});

describe("instanceState", () => {
	it("reads the app state reported by the manager", () => {
		expect(instanceState(makeInstance({ app_state: "stopped" }))).toBe("stopped");
		expect(instanceState(makeInstance({ app_state: "running" }))).toBe("running");
	});

	it("falls back to unknown without a state or an instance", () => {
		expect(instanceState(makeInstance({ app_state: undefined }))).toBe("unknown");
		expect(instanceState(undefined)).toBe("unknown");
	});
});

describe("routeStatus", () => {
	const containerOf = (status: string) => makeContainer({ name: `c-${status}`, status });
	const resolvedContainer = (status: string): ResolvedUpstream => {
		const container = containerOf(status);
		return {
			kind: "container",
			raw: container.name,
			label: container.name,
			port: null,
			targetPort: null,
			container,
			hostApp: undefined,
		};
	};
	const known = { containers: true, checks: true };

	it("is App stopped whenever the proxy app is stopped, whatever the route says", () => {
		const instance = makeInstance({ app_state: "stopped" });
		expect(routeStatus(makeRoute({ status: "healthy" }), instance, [], known)).toBe("App stopped");
		expect(routeStatus(makeRoute({ status: "degraded" }), instance, [], known)).toBe("App stopped");
		expect(
			routeStatus(makeRoute({ status: "unknown" }), instance, [resolvedContainer("exited")], known),
		).toBe("App stopped");
	});

	it("is Disabled when every upstream is a stopped container", () => {
		for (const status of ["exited", "dead", "created", "stopped"]) {
			expect(routeStatus(makeRoute(), makeInstance(), [resolvedContainer(status)], known)).toBe(
				"Disabled",
			);
		}
		expect(
			routeStatus(
				makeRoute(),
				makeInstance(),
				[resolvedContainer("exited"), resolvedContainer("dead")],
				known,
			),
		).toBe("Disabled");
	});

	it("keeps Disabled ahead of what the route reports", () => {
		for (const status of ["degraded", "unknown"] as const) {
			expect(
				routeStatus(makeRoute({ status }), makeInstance(), [resolvedContainer("exited")], known),
			).toBe("Disabled");
		}
		expect(routeStatus(makeRoute(), undefined, [resolvedContainer("exited")], known)).toBe(
			"Disabled",
		);
	});

	it("is not Disabled when one container runs, when a raw upstream is mixed in or without container data", () => {
		expect(
			routeStatus(
				makeRoute(),
				makeInstance(),
				[resolvedContainer("exited"), resolvedContainer("running")],
				known,
			),
		).toBe("Active");
		expect(
			routeStatus(
				makeRoute(),
				makeInstance(),
				[resolvedContainer("exited"), raw("10.0.0.1:80")],
				known,
			),
		).toBe("Active");
		expect(
			routeStatus(makeRoute(), makeInstance(), [resolvedContainer("exited")], {
				containers: false,
				checks: true,
			}),
		).toBe("Active");
		expect(routeStatus(makeRoute(), makeInstance(), [], known)).toBe("Active");
	});

	it("is not Disabled for paused or restarting containers", () => {
		expect(routeStatus(makeRoute(), makeInstance(), [resolvedContainer("paused")], known)).toBe(
			"Active",
		);
		expect(routeStatus(makeRoute(), makeInstance(), [resolvedContainer("restarting")], known)).toBe(
			"Active",
		);
	});

	it("is Degraded for a degraded route on a running proxy", () => {
		expect(routeStatus(makeRoute({ status: "degraded" }), makeInstance(), [], known)).toBe(
			"Degraded",
		);
	});

	it("is Unknown for an unknown route or a missing instance", () => {
		expect(routeStatus(makeRoute({ status: "unknown" }), makeInstance(), [], known)).toBe(
			"Unknown",
		);
		expect(routeStatus(makeRoute({ status: "healthy" }), undefined, [], known)).toBe("Unknown");
	});

	it("is Active for a healthy route on a running proxy", () => {
		expect(routeStatus(makeRoute({ status: "healthy" }), makeInstance(), [], known)).toBe("Active");
	});

	it("keeps Degraded when the instance is missing but the route is degraded", () => {
		expect(routeStatus(makeRoute({ status: "degraded" }), undefined, [], known)).toBe("Degraded");
	});

	it("does not call a proxy with an unknown app state stopped", () => {
		const instance = makeInstance({ app_state: "unknown" });
		expect(routeStatus(makeRoute({ status: "degraded" }), instance, [], known)).toBe("Degraded");
	});
});

describe("routeCheck", () => {
	const container = makeContainer({ name: "web" });
	const hostApp = makeHostApp({ name: "api.service", source: "systemd" });
	const containerUpstream: ResolvedUpstream = {
		kind: "container",
		raw: "web:80",
		label: "web",
		port: 80,
		targetPort: 80,
		container,
		hostApp: undefined,
	};
	const hostUpstream: ResolvedUpstream = {
		kind: "host_app",
		raw: "127.0.0.1:8081",
		label: "api",
		port: 8081,
		targetPort: 8081,
		container: undefined,
		hostApp,
	};
	const containerCheck = (overrides: Partial<HealthCheckRecord> = {}) =>
		makeCheck({ target_type: "container", container: container.id, ...overrides });
	const hostCheck = (overrides: Partial<HealthCheckRecord> = {}) =>
		makeCheck({
			target_type: "host_app",
			app_source: "systemd",
			app_name: "api.service",
			...overrides,
		});

	it("is unavailable when health checks are not known", () => {
		expect(routeCheck([containerUpstream], [containerCheck()], false)).toEqual({
			kind: "unavailable",
		});
	});

	it("has nothing to check without a container or host app upstream", () => {
		expect(routeCheck([], [containerCheck()], true)).toEqual({ kind: "none" });
		expect(routeCheck([raw("10.0.0.1:80")], [containerCheck()], true)).toEqual({ kind: "none" });
	});

	it("offers the first resolvable upstream as the target when no check exists", () => {
		const result = routeCheck([raw("10.0.0.1:80"), hostUpstream, containerUpstream], [], true);
		expect(result).toMatchObject({ kind: "missing", target: hostUpstream });
	});

	it("is paused when every matching check is disabled", () => {
		const result = routeCheck([containerUpstream], [containerCheck({ enabled: false })], true);
		expect(result.kind).toBe("paused");
	});

	it("is failing with the highest failure count among unhealthy checks", () => {
		const result = routeCheck(
			[containerUpstream, hostUpstream],
			[
				containerCheck({ status: "unhealthy", consecutive_failures: 2 }),
				hostCheck({ status: "unhealthy", consecutive_failures: 5 }),
				hostCheck({ status: "healthy" }),
			],
			true,
		);
		expect(result).toMatchObject({ kind: "failing", failures: 5 });
	});

	it("is passing with the slowest healthy response", () => {
		const result = routeCheck(
			[containerUpstream, hostUpstream],
			[
				containerCheck({ status: "healthy", last_success_ms: 42 }),
				hostCheck({ status: "healthy", last_success_ms: 130 }),
			],
			true,
		);
		expect(result).toMatchObject({ kind: "passing", ms: 130 });
	});

	it("omits the response time when it is not positive", () => {
		const result = routeCheck(
			[containerUpstream],
			[containerCheck({ status: "healthy", last_success_ms: 0 })],
			true,
		);
		expect(result).toMatchObject({ kind: "passing", ms: null });
	});

	it("is pending when every enabled check is still unknown", () => {
		const result = routeCheck([containerUpstream], [containerCheck({ status: "unknown" })], true);
		expect(result.kind).toBe("pending");
	});

	it("ignores disabled checks when an enabled one decides", () => {
		const result = routeCheck(
			[containerUpstream],
			[
				containerCheck({ enabled: false, status: "unhealthy", consecutive_failures: 9 }),
				containerCheck({ status: "healthy", last_success_ms: 10 }),
			],
			true,
		);
		expect(result).toMatchObject({ kind: "passing", ms: 10 });
	});

	it("does not match a host app check from another source", () => {
		const pm2Check = hostCheck({ app_source: "pm2", status: "unhealthy", consecutive_failures: 3 });
		const result = routeCheck([hostUpstream], [pm2Check], true);
		expect(result.kind).toBe("missing");
	});

	it("does not match checks of other containers or of the wrong target type", () => {
		const other = containerCheck({ container: "someone-else", status: "unhealthy" });
		const wrongType = containerCheck({ target_type: "host_app" });
		expect(routeCheck([containerUpstream], [other, wrongType], true).kind).toBe("missing");
	});
});

describe("route keys", () => {
	it("builds an instance key from kind, source and app", () => {
		expect(
			instanceKey(makeInstance({ kind: "nginx", source: "systemd", app: "nginx.service" })),
		).toBe("nginx|systemd|nginx.service");
	});

	it("keeps keys stable when the ids change on the next report", () => {
		const first = makeInstance({ id: "old-instance" });
		const second = makeInstance({ id: "new-instance" });
		const before = routeKeys([makeRoute({ id: "r-old", instance: "old-instance" })], [first]);
		const after = routeKeys([makeRoute({ id: "r-new", instance: "new-instance" })], [second]);
		expect(before).toEqual(after);
	});

	it("numbers identical tuples inside the same instance", () => {
		const instance = makeInstance({ id: "inst" });
		const route = makeRoute({ instance: "inst" });
		const keys = routeKeys([route, { ...route, id: "other-id" }], [instance]);
		expect(new Set(keys).size).toBe(2);
		expect(keys[0]?.endsWith("|0")).toBe(true);
		expect(keys[1]?.endsWith("|1")).toBe(true);
	});

	it("tells apart locations that differ only by path or upstream", () => {
		const instance = makeInstance({ id: "inst" });
		const keys = routeKeys(
			[
				makeRoute({ instance: "inst", paths: ["/a"], upstreams: ["app:80"] }),
				makeRoute({ instance: "inst", paths: ["/b"], upstreams: ["app:80"] }),
				makeRoute({ instance: "inst", paths: ["/a"], upstreams: ["app:81"] }),
			],
			[instance],
		);
		expect(new Set(keys).size).toBe(3);
	});

	it("falls back to the raw instance id when the instance is not in the list", () => {
		const [key] = routeKeys([makeRoute({ instance: "gone" })], []);
		expect(key?.startsWith("unknown|gone|")).toBe(true);
	});

	it("tolerates null lists", () => {
		const instance = makeInstance({ id: "inst" });
		const route = makeRoute({
			instance: "inst",
			hosts: null,
			paths: null,
			upstreams: null,
			middlewares: null,
		});
		expect(() => routeKeys([route], [instance])).not.toThrow();
	});
});

describe("routeLabel and unitLabel", () => {
	it("uses the first host, then the route name", () => {
		expect(routeLabel(makeRoute({ hosts: ["a.example.test", "b.example.test"] }))).toBe(
			"a.example.test",
		);
		expect(routeLabel(makeRoute({ hosts: [], name: "redirect" }))).toBe("redirect");
		expect(routeLabel(makeRoute({ hosts: null, name: "redirect" }))).toBe("redirect");
	});

	it("keeps a wildcard host in the label", () => {
		expect(routeLabel(makeRoute({ hosts: ["*.example.test"] }))).toBe("*.example.test");
	});

	it("adds the service suffix only for systemd units that lack it", () => {
		expect(unitLabel(makeInstance({ source: "systemd", app: "nginx.service" }))).toBe(
			"nginx.service",
		);
		expect(unitLabel(makeInstance({ source: "systemd", app: "nginx" }))).toBe("nginx.service");
		expect(unitLabel(makeInstance({ source: "docker", app: "traefik" }))).toBe("traefik");
		expect(unitLabel(makeInstance({ source: "process", app: "traefik" }))).toBe("traefik");
	});
});

describe("openSiteUrl", () => {
	it("uses https with TLS and http without", () => {
		expect(openSiteUrl(makeRoute({ hosts: ["shop.example.test"], tls: true }))).toBe(
			"https://shop.example.test/",
		);
		expect(openSiteUrl(makeRoute({ hosts: ["shop.example.test"], tls: false }))).toBe(
			"http://shop.example.test/",
		);
	});

	it("skips invalid hosts and takes the first valid one", () => {
		expect(openSiteUrl(makeRoute({ hosts: ["*.example.test", "ok.example.test"] }))).toBe(
			"https://ok.example.test/",
		);
	});

	it("accepts IPv4 literals", () => {
		expect(openSiteUrl(makeRoute({ hosts: ["10.0.0.5"], tls: false }))).toBe("http://10.0.0.5/");
	});

	it("rejects wildcards, regexes, userinfo, separators and spaces", () => {
		for (const host of [
			"*.example.test",
			"~^shop\\..*$",
			"shop@evil.test",
			"shop.example.test/path",
			"shop.example.test\\x",
			"shop example.test",
			"shop.example.test:8443",
			"-bad.example.test",
			"bad-.example.test",
			"999.1.1.1",
			"2130706433",
			"1.1",
			"0x7f.1",
			"",
		]) {
			expect(openSiteUrl(makeRoute({ hosts: [host] })), host).toBeNull();
		}
	});

	it("rejects hosts longer than the DNS limit", () => {
		const long = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.test`;
		expect(openSiteUrl(makeRoute({ hosts: [long] }))).toBeNull();
	});

	it("is null for a route without hosts", () => {
		expect(openSiteUrl(makeRoute({ hosts: [] }))).toBeNull();
		expect(openSiteUrl(makeRoute({ hosts: null }))).toBeNull();
	});
});

describe("sortProblemsFirst", () => {
	function row(label: string, status: RouteRow["status"], check: RouteRow["check"]): RouteRow {
		return {
			key: label,
			route: makeRoute({ hosts: [label], name: label }),
			instance: undefined,
			resolved: [],
			status,
			check,
		};
	}

	it("orders failing checks, then stopped and degraded, unknown, disabled and active", () => {
		const rows = [
			row("e.example.test", "Active", { kind: "none" }),
			row("d.example.test", "Disabled", { kind: "none" }),
			row("c.example.test", "Unknown", { kind: "none" }),
			row("b.example.test", "App stopped", { kind: "none" }),
			row("a.example.test", "Degraded", { kind: "none" }),
			row("z.example.test", "Active", {
				kind: "failing",
				failures: 3,
				check: makeCheck({ status: "unhealthy" }),
			}),
		];

		expect(sortProblemsFirst(rows).map((item) => item.route.hosts?.[0])).toEqual([
			"z.example.test",
			"a.example.test",
			"b.example.test",
			"c.example.test",
			"d.example.test",
			"e.example.test",
		]);
	});

	it("sorts inside a group by the label and does not mutate the input", () => {
		const rows = [
			row("beta.example.test", "Active", { kind: "none" }),
			row("alpha.example.test", "Active", { kind: "none" }),
		];
		const sorted = sortProblemsFirst(rows);

		expect(sorted.map((item) => item.key)).toEqual(["alpha.example.test", "beta.example.test"]);
		expect(rows[0]?.key).toBe("beta.example.test");
	});

	it("sorts a route without hosts by its name", () => {
		const nameless: RouteRow = {
			...row("x", "Active", { kind: "none" }),
			route: makeRoute({ hosts: null, name: "aaa-redirect" }),
			key: "nameless",
		};
		const sorted = sortProblemsFirst([
			row("zzz.example.test", "Active", { kind: "none" }),
			nameless,
		]);
		expect(sorted[0]?.key).toBe("nameless");
	});
});

describe("buildRouteRows", () => {
	it("joins routes with their instance, upstreams, status and check", () => {
		const instance = makeInstance({ id: "inst", app_state: "running" });
		const container = makeContainer({ name: "web", status: "running" });
		const route = makeRoute({ instance: "inst", upstreams: ["web:80"] });
		const check = makeCheck({
			target_type: "container",
			container: container.id,
			status: "unhealthy",
			consecutive_failures: 4,
		});

		const [row] = buildRouteRows({
			routes: [route],
			instances: [instance],
			containers: [container],
			hostApps: [],
			checks: [check],
			known: { containers: true, hostApps: true, checks: true },
		});

		expect(row?.instance).toBe(instance);
		expect(row?.resolved[0]?.kind).toBe("container");
		expect(row?.status).toBe("Active");
		expect(row?.check).toMatchObject({ kind: "failing", failures: 4 });
		expect(row?.key).toContain("nginx|systemd|nginx.service");
	});

	it("keeps rows for routes whose instance is not in the list", () => {
		const [row] = buildRouteRows({
			routes: [makeRoute({ instance: "gone" })],
			instances: [],
			containers: [],
			hostApps: [],
			checks: [],
			known: { containers: true, hostApps: true, checks: true },
		});

		expect(row?.instance).toBeUndefined();
		expect(row?.status).toBe("Unknown");
	});
});

describe("route identity across proxy reports", () => {
	const identity = {
		instance_kind: "nginx",
		instance_source: "systemd",
		instance_app: "nginx.service",
	} as const;
	const oldInstance = makeInstance({ id: "old-instance", app_state: "stopped" });
	const newInstance = makeInstance({ id: "new-instance", app_state: "stopped" });

	it("keeps the key when the routes and the instances come from different reports", () => {
		const route = makeRoute({ instance: "new-instance", ...identity });
		const [matched] = routeKeys([route], [newInstance]);
		const [mismatched] = routeKeys([route], [oldInstance]);
		const [alone] = routeKeys([route], []);
		expect(mismatched).toBe(matched);
		expect(alone).toBe(matched);
	});

	it("finds the instance by identity when the ids no longer match", () => {
		const [row] = buildRouteRows({
			routes: [makeRoute({ instance: "new-instance", ...identity })],
			instances: [oldInstance],
			containers: [],
			hostApps: [],
			checks: [],
			known: { containers: true, hostApps: true, checks: true },
		});
		expect(row?.instance).toBe(oldInstance);
		expect(row?.status).toBe("App stopped");
	});

	it("does not borrow an instance for a route without an identity", () => {
		const [row] = buildRouteRows({
			routes: [
				makeRoute({ instance: "gone", instance_kind: "", instance_source: "", instance_app: "" }),
			],
			instances: [oldInstance],
			containers: [],
			hostApps: [],
			checks: [],
			known: { containers: true, hostApps: true, checks: true },
		});
		expect(row?.instance).toBeUndefined();
		expect(row?.status).toBe("Unknown");
	});
});
