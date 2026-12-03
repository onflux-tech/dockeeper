import type {
	HealthCheckRecord,
	HostAppRecord,
	ProxyInstanceRecord,
	ProxyRouteRecord,
	ServerContainer,
} from "@/types/pocketbase";

export type AppState = "running" | "stopped" | "unknown";
export type RouteStatus = "Active" | "App stopped" | "Disabled" | "Degraded" | "Unknown";
export type UpstreamKind = "container" | "host_app" | "raw";

export interface ParsedUpstream {
	raw: string;
	host: string;
	port: number | null;
	resolvable: boolean;
}

export interface UpstreamSources {
	containers: ServerContainer[];
	hostApps: HostAppRecord[];
	containersKnown: boolean;
	hostAppsKnown: boolean;
}

export interface ResolvedUpstream {
	kind: UpstreamKind;
	raw: string;
	label: string;
	port: number | null;
	targetPort: number | null;
	container: ServerContainer | undefined;
	hostApp: HostAppRecord | undefined;
}

export interface RouteStatusKnown {
	containers: boolean;
	checks: boolean;
}

export type RouteCheck =
	| { kind: "unavailable" }
	| { kind: "none" }
	| { kind: "missing"; target: ResolvedUpstream }
	| { kind: "paused"; check: HealthCheckRecord }
	| { kind: "failing"; failures: number; check: HealthCheckRecord }
	| { kind: "passing"; ms: number | null; check: HealthCheckRecord }
	| { kind: "pending"; check: HealthCheckRecord };

export interface RouteRow {
	key: string;
	route: ProxyRouteRecord;
	instance: ProxyInstanceRecord | undefined;
	resolved: ResolvedUpstream[];
	status: RouteStatus;
	check: RouteCheck;
}

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "0.0.0.0", "::1"]);
const STOPPED_CONTAINER_STATES = new Set(["exited", "dead", "created", "stopped"]);
const HOSTNAME =
	/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

function parseToken(token: string): ParsedUpstream {
	if (/^unix:|^[\w-]+@internal$/i.test(token) || token.includes("$")) {
		return { raw: token, host: "", port: null, resolvable: false };
	}

	let rest = token.replace(SCHEME, "");
	const cut = rest.search(/[/?#]/);
	if (cut >= 0) rest = rest.slice(0, cut);
	const at = rest.lastIndexOf("@");
	if (at >= 0) rest = rest.slice(at + 1);

	let host = rest;
	let port: number | null = null;
	const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(rest);
	if (bracketed) {
		host = bracketed[1] ?? "";
		port = bracketed[2] ? Number(bracketed[2]) : null;
	} else {
		const colon = rest.lastIndexOf(":");
		if (colon >= 0 && rest.indexOf(":") === colon) {
			const suffix = rest.slice(colon + 1);
			if (/^\d+$/.test(suffix)) {
				host = rest.slice(0, colon);
				port = Number(suffix);
			} else if (suffix === "") {
				host = rest.slice(0, colon);
			}
		}
	}

	host = host.toLowerCase();
	return { raw: token, host, port, resolvable: host !== "" };
}

export function parseUpstreams(upstreams: readonly string[] | null | undefined): ParsedUpstream[] {
	const parsed: ParsedUpstream[] = [];
	for (const entry of upstreams ?? []) {
		for (const part of entry.split(",")) {
			const token = part.trim();
			if (token) parsed.push(parseToken(token));
		}
	}
	return parsed;
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

function parseJson(value: unknown): unknown {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
}

interface PublishedPort {
	publicPort: number;
	privatePort: number;
}

function publishedPorts(ports: unknown): PublishedPort[] {
	const value = parseJson(ports);
	const result: PublishedPort[] = [];

	if (Array.isArray(value)) {
		for (const entry of value) {
			const item = asRecord(entry);
			if (!item) continue;
			const publicPort = Number(item.PublicPort);
			const privatePort = Number(item.PrivatePort);
			if (publicPort > 0 && privatePort > 0) result.push({ publicPort, privatePort });
		}
		return result;
	}

	const mapping = asRecord(value);
	if (!mapping) return result;
	for (const [key, bindings] of Object.entries(mapping)) {
		const privatePort = Number.parseInt(key, 10);
		if (!(privatePort > 0) || !Array.isArray(bindings)) continue;
		for (const binding of bindings) {
			const publicPort = Number(asRecord(binding)?.HostPort);
			if (publicPort > 0) result.push({ publicPort, privatePort });
		}
	}
	return result;
}

function containerIps(container: ServerContainer): string[] {
	const networks = asRecord(parseJson(container.networks));
	if (!networks) return [];
	const ips: string[] = [];
	for (const network of Object.values(networks)) {
		const address = asRecord(network)?.IPAddress;
		if (typeof address === "string" && address !== "") ips.push(address);
	}
	return ips;
}

function normalizedName(name: string): string {
	return name.replace(/^\//, "").toLowerCase();
}

function displayName(name: string): string {
	return name.replace(/^\//, "");
}

function unitName(name: string): string {
	return name.replace(/\.service$/, "");
}

function byContainerName(a: ServerContainer, b: ServerContainer): number {
	return normalizedName(a.name).localeCompare(normalizedName(b.name));
}

function byHostAppName(a: HostAppRecord, b: HostAppRecord): number {
	return a.name.localeCompare(b.name);
}

function fromContainer(
	item: ParsedUpstream,
	container: ServerContainer,
	targetPort: number | null,
): ResolvedUpstream {
	return {
		kind: "container",
		raw: item.raw,
		label: displayName(container.name),
		port: item.port,
		targetPort,
		container,
		hostApp: undefined,
	};
}

function fromHostApp(item: ParsedUpstream, hostApp: HostAppRecord): ResolvedUpstream {
	return {
		kind: "host_app",
		raw: item.raw,
		label: unitName(hostApp.name),
		port: item.port,
		targetPort: item.port,
		container: undefined,
		hostApp,
	};
}

function resolveOne(
	item: ParsedUpstream,
	containers: ServerContainer[],
	hostApps: HostAppRecord[],
	sources: UpstreamSources,
): ResolvedUpstream {
	if (item.resolvable) {
		if (sources.containersKnown) {
			const named = containers.find((container) => normalizedName(container.name) === item.host);
			if (named) return fromContainer(item, named, item.port);

			const composed = containers.filter(
				(container) =>
					container.compose_service && container.compose_service.toLowerCase() === item.host,
			);
			if (composed.length > 0) {
				const pick = composed.find((container) => container.status === "running") ?? composed[0];
				if (pick) return fromContainer(item, pick, item.port);
			}

			const addressed = containers.find((container) => containerIps(container).includes(item.host));
			if (addressed) return fromContainer(item, addressed, item.port);

			if (LOCAL_HOSTS.has(item.host) && item.port !== null) {
				for (const container of containers) {
					const match = publishedPorts(container.ports).find(
						(port) => port.publicPort === item.port,
					);
					if (match) return fromContainer(item, container, match.privatePort);
				}
			}
		}

		if (sources.hostAppsKnown && LOCAL_HOSTS.has(item.host) && item.port !== null) {
			const listening = hostApps.find((hostApp) =>
				(hostApp.ports ?? []).includes(item.port as number),
			);
			if (listening) return fromHostApp(item, listening);
		}
	}

	return {
		kind: "raw",
		raw: item.raw,
		label: item.raw,
		port: item.port,
		targetPort: null,
		container: undefined,
		hostApp: undefined,
	};
}

export function resolveUpstreams(
	parsed: ParsedUpstream[],
	sources: UpstreamSources,
): ResolvedUpstream[] {
	const containers = [...sources.containers].sort(byContainerName);
	const hostApps = [...sources.hostApps].sort(byHostAppName);
	return parsed.map((item) => resolveOne(item, containers, hostApps, sources));
}

export function instanceState(instance: ProxyInstanceRecord | undefined): AppState {
	return instance?.app_state ?? "unknown";
}

export function routeStatus(
	route: ProxyRouteRecord,
	instance: ProxyInstanceRecord | undefined,
	resolved: ResolvedUpstream[],
	known: RouteStatusKnown,
): RouteStatus {
	if (instanceState(instance) === "stopped") return "App stopped";

	if (
		known.containers &&
		resolved.length > 0 &&
		resolved.every(
			(upstream) =>
				upstream.kind === "container" &&
				upstream.container !== undefined &&
				STOPPED_CONTAINER_STATES.has(upstream.container.status),
		)
	) {
		return "Disabled";
	}

	if (route.status === "degraded") return "Degraded";
	if (route.status === "unknown" || !instance) return "Unknown";
	return "Active";
}

function matchesUpstream(check: HealthCheckRecord, upstream: ResolvedUpstream): boolean {
	if (upstream.kind === "container" && upstream.container) {
		return check.target_type === "container" && check.container === upstream.container.id;
	}
	if (upstream.kind === "host_app" && upstream.hostApp) {
		return (
			check.target_type === "host_app" &&
			check.app_source === upstream.hostApp.source &&
			check.app_name === upstream.hostApp.name
		);
	}
	return false;
}

export function routeCheck(
	resolved: ResolvedUpstream[],
	checks: HealthCheckRecord[],
	checksKnown: boolean,
): RouteCheck {
	if (!checksKnown) return { kind: "unavailable" };

	const targets = resolved.filter((upstream) => upstream.kind !== "raw");
	const target = targets[0];
	if (!target) return { kind: "none" };

	const candidates = checks.filter((check) =>
		targets.some((upstream) => matchesUpstream(check, upstream)),
	);
	const first = candidates[0];
	if (!first) return { kind: "missing", target };

	const enabled = candidates.filter((check) => check.enabled);
	if (enabled.length === 0) return { kind: "paused", check: first };

	const unhealthy = enabled.filter((check) => check.status === "unhealthy");
	if (unhealthy.length > 0) {
		const worst = unhealthy.reduce((current, check) =>
			check.consecutive_failures > current.consecutive_failures ? check : current,
		);
		return { kind: "failing", failures: worst.consecutive_failures, check: worst };
	}

	const healthy = enabled.filter((check) => check.status === "healthy");
	if (healthy.length > 0) {
		const slowest = healthy.reduce((current, check) =>
			check.last_success_ms > current.last_success_ms ? check : current,
		);
		return {
			kind: "passing",
			ms: slowest.last_success_ms > 0 ? slowest.last_success_ms : null,
			check: slowest,
		};
	}

	return { kind: "pending", check: enabled[0] ?? first };
}

export function addCheckTarget(row: RouteRow): ResolvedUpstream | null {
	if (row.status === "Disabled" || row.check.kind !== "missing") return null;
	return row.check.target;
}

export function instanceKey(instance: ProxyInstanceRecord): string {
	return `${instance.kind}|${instance.source}|${instance.app}`;
}

function routeIdentity(route: ProxyRouteRecord): string | null {
	if (!route.instance_kind) return null;
	return `${route.instance_kind}|${route.instance_source ?? ""}|${route.instance_app ?? ""}`;
}

export function routeKeys(routes: ProxyRouteRecord[], instances: ProxyInstanceRecord[]): string[] {
	const byId = new Map(instances.map((instance) => [instance.id, instance]));
	const seen = new Map<string, number>();

	return routes.map((route) => {
		const instance = byId.get(route.instance);
		const owner =
			routeIdentity(route) ?? (instance ? instanceKey(instance) : `unknown|${route.instance}`);
		const base = [
			owner,
			route.name,
			(route.paths ?? []).join(","),
			(route.hosts ?? []).join(","),
			(route.upstreams ?? []).join(","),
		].join("|");
		const occurrence = seen.get(base) ?? 0;
		seen.set(base, occurrence + 1);
		return `${base}|${occurrence}`;
	});
}

export function routeLabel(route: ProxyRouteRecord): string {
	return route.hosts?.[0] || route.name;
}

export function unitLabel(instance: ProxyInstanceRecord): string {
	if (instance.app.endsWith(".service")) return instance.app;
	return instance.source === "systemd" ? `${instance.app}.service` : instance.app;
}

export function openSiteUrl(route: ProxyRouteRecord): string | null {
	const scheme = route.tls ? "https" : "http";
	for (const host of route.hosts ?? []) {
		if (!HOSTNAME.test(host)) continue;
		try {
			const url = new URL(`${scheme}://${host}/`);
			if (url.hostname === host.toLowerCase()) return url.toString();
		} catch {
			continue;
		}
	}
	return null;
}

function problemRank(row: RouteRow): number {
	if (row.check.kind === "failing") return 0;
	switch (row.status) {
		case "App stopped":
		case "Degraded":
			return 1;
		case "Unknown":
			return 2;
		case "Disabled":
			return 3;
		default:
			return 4;
	}
}

export function sortProblemsFirst(rows: RouteRow[]): RouteRow[] {
	return [...rows].sort((a, b) => {
		const rank = problemRank(a) - problemRank(b);
		if (rank !== 0) return rank;
		return routeLabel(a.route).toLowerCase().localeCompare(routeLabel(b.route).toLowerCase());
	});
}

export interface RouteRowsInput {
	routes: ProxyRouteRecord[];
	instances: ProxyInstanceRecord[];
	containers: ServerContainer[];
	hostApps: HostAppRecord[];
	checks: HealthCheckRecord[];
	known: { containers: boolean; hostApps: boolean; checks: boolean };
}

export function buildRouteRows(input: RouteRowsInput): RouteRow[] {
	const instanceById = new Map(input.instances.map((instance) => [instance.id, instance]));
	const instanceByKey = new Map(
		input.instances.map((instance) => [instanceKey(instance), instance]),
	);
	const keys = routeKeys(input.routes, input.instances);
	const sources: UpstreamSources = {
		containers: input.containers,
		hostApps: input.hostApps,
		containersKnown: input.known.containers,
		hostAppsKnown: input.known.hostApps,
	};

	return input.routes.map((route, index) => {
		const instance =
			instanceById.get(route.instance) ?? instanceByKey.get(routeIdentity(route) ?? "");
		const resolved = resolveUpstreams(parseUpstreams(route.upstreams), sources);
		return {
			key: keys[index] ?? route.id,
			route,
			instance,
			resolved,
			status: routeStatus(route, instance, resolved, {
				containers: input.known.containers,
				checks: input.known.checks,
			}),
			check: routeCheck(resolved, input.checks, input.known.checks),
		};
	});
}
