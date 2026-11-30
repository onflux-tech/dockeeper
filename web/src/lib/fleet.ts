import { formatBytes } from "@/lib/format";
import type { ServerRecord } from "@/types/pocketbase";

export type FleetSortKey = "name" | "status" | "cpu" | "ram" | "disk" | "uptime";

export interface FleetQuery {
	search?: string;
	tag?: string;
	sort?: FleetSortKey;
}

const STATUS_ORDER: Record<string, number> = {
	online: 0,
	pending: 1,
	error: 2,
	offline: 3,
};

export function serverTags(server: ServerRecord): string[] {
	const raw: unknown = server.tags;
	let values: unknown = raw;
	if (typeof raw === "string") {
		try {
			values = JSON.parse(raw);
		} catch {
			values = [raw];
		}
	}
	if (!Array.isArray(values)) return [];
	return values.filter((value): value is string => typeof value === "string" && value.length > 0);
}

export function filterAndSortServers(
	servers: ServerRecord[],
	{ search = "", tag = "all", sort = "name" }: FleetQuery = {},
): ServerRecord[] {
	const needle = search.trim().toLowerCase();
	const filtered = servers.filter((server) => {
		if (tag !== "all" && tag !== "" && !serverTags(server).includes(tag)) return false;
		if (!needle) return true;
		return [server.name, server.hostname, server.ip_address].some((value) =>
			(value ?? "").toLowerCase().includes(needle),
		);
	});

	return [...filtered].sort((a, b) => compareServers(a, b, sort));
}

function compareServers(a: ServerRecord, b: ServerRecord, sort: FleetSortKey): number {
	switch (sort) {
		case "status":
			return (
				(STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
				a.name.localeCompare(b.name)
			);
		case "cpu":
			return b.current_cpu - a.current_cpu;
		case "ram":
			return b.current_ram - a.current_ram;
		case "disk":
			return b.current_disk - a.current_disk;
		case "uptime":
			return b.uptime_seconds - a.uptime_seconds;
		default:
			return a.name.localeCompare(b.name);
	}
}

export function fleetSubtitle(servers: ServerRecord[]): string {
	if (servers.length === 0) return "No servers connected";

	const parts = [`${servers.length} ${servers.length === 1 ? "server" : "servers"}`];
	const online = servers.filter((server) => server.status === "online").length;
	const offline = servers.filter((server) => server.status === "offline").length;
	const pending = servers.filter((server) => server.status === "pending").length;
	const failed = servers.filter((server) => server.status === "error").length;

	if (offline + pending + failed === 0) {
		parts.push("all online");
	} else {
		parts.push(`${online} online`);
		if (offline > 0) parts.push(`${offline} offline`);
		if (pending > 0) parts.push(`${pending} pending`);
		if (failed > 0) parts.push(`${failed} error`);
	}

	const hostOnly = servers.filter((server) => server.orchestrator === "none").length;
	if (hostOnly > 0) {
		parts.push(`${hostOnly} ${hostOnly === 1 ? "runs" : "run"} host apps only`);
	}

	return parts.join(" · ");
}

function normalizeVersion(version?: string): string {
	return (version ?? "").trim().replace(/^v/i, "");
}

function isDevVersion(version: string): boolean {
	return version === "dev" || version === "develop";
}

export function agentVersionNote(servers: ServerRecord[], managerVersion?: string): string | null {
	const target = normalizeVersion(managerVersion);
	if (servers.length === 0 || !target) return null;

	const normalized = servers.map((server) => normalizeVersion(server.agent_version).toLowerCase());
	const devNames = servers
		.filter((_, index) => isDevVersion(normalized[index]))
		.map((server) => server.name);
	const matching = normalized.filter(
		(version) => version !== "" && !isDevVersion(version) && version === target.toLowerCase(),
	).length;

	let summary: string;
	if (devNames.length > 0) {
		summary = `${matching} agents match the manager version (${target}).`;
	} else if (matching === servers.length) {
		summary =
			servers.length === 1
				? `The agent matches the manager version (${target}).`
				: `All ${servers.length} agents match the manager version (${target}).`;
	} else {
		summary = `${matching} of ${servers.length} agents match the manager version (${target}).`;
	}

	if (devNames.length === 0) return summary;

	const devSentence =
		devNames.length === 1
			? `${devNames[0]} runs a dev build.`
			: `${devNames.join(", ")} run dev builds.`;
	return `${summary} ${devSentence}`;
}

export function maskCommand(command: string): string {
	return command.replace(/((?:--?)?token=)([^\s'"]+)/g, "$1••••••••");
}

export function compactNumber(value: number): string {
	if (value >= 1_000_000_000) return `${oneDecimal(value / 1_000_000_000)}B`;
	if (value >= 1_000_000) return `${oneDecimal(value / 1_000_000)}M`;
	if (value >= 1_000) return `${oneDecimal(value / 1_000)}K`;
	return String(value);
}

function oneDecimal(value: number): string {
	return value.toFixed(1).replace(/\.0$/, "");
}

export function connectionFacts(server: ServerRecord): string {
	const parts: string[] = [];
	if (server.os && server.arch) parts.push(`${server.os}/${server.arch}`);
	else if (server.os) parts.push(server.os);
	if (server.docker_version) parts.push(`Docker ${server.docker_version}`);
	if (server.agent_version) parts.push(`agent ${server.agent_version}`);
	if (server.cpu_cores > 0) parts.push(`${server.cpu_cores} cores`);
	if (server.mem_total > 0) parts.push(`${formatBytes(server.mem_total)} RAM`);
	return parts.join(" · ");
}

export function formatElapsed(seconds: number): string {
	const safe = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(safe / 3600);
	const minutes = Math.floor((safe % 3600) / 60);
	const remainder = safe % 60;
	const pad = (value: number) => String(value).padStart(2, "0");
	if (hours > 0) return `${hours}:${pad(minutes)}:${pad(remainder)}`;
	return `${minutes}:${pad(remainder)}`;
}
