import { describe, expect, it } from "vitest";
import {
	agentVersionNote,
	compactNumber,
	connectionFacts,
	filterAndSortServers,
	fleetSubtitle,
	formatElapsed,
	maskCommand,
	serverTags,
} from "../fleet";
import type { ServerRecord } from "@/types/pocketbase";

function makeServer(overrides: Partial<ServerRecord> = {}): ServerRecord {
	return {
		id: "s1",
		name: "alpha",
		hostname: "alpha",
		ip_address: "10.0.0.1",
		os: "linux",
		arch: "amd64",
		docker_version: "27.3.1",
		agent_version: "0.10.0",
		status: "online",
		orchestrator: "docker",
		last_seen: "2026-11-30T12:00:00Z",
		enrolled_at: "2026-11-01T12:00:00Z",
		labels: null,
		cert_expires_at: "",
		description: "",
		cpu_model: "",
		cpu_cores: 4,
		mem_total: 7.8 * 1024 ** 3,
		current_cpu: 10,
		current_ram: 20,
		current_disk: 30,
		uptime_seconds: 86_400,
		connectivity_status: "healthy",
		connectivity_checked_at: "",
		connectivity_latency_ms: 0,
		connectivity_details: null,
		view_scope: "auto",
		tags: [],
		...overrides,
	} as ServerRecord;
}

describe("serverTags", () => {
	it("parses an array and ignores empty values", () => {
		expect(serverTags(makeServer({ tags: ["prod", "", "web"] }))).toEqual(["prod", "web"]);
	});

	it("parses a legacy JSON string", () => {
		expect(serverTags(makeServer({ tags: '["prod","web"]' as unknown as string[] }))).toEqual([
			"prod",
			"web",
		]);
	});

	it("returns an empty list without tags", () => {
		expect(serverTags(makeServer({ tags: undefined as unknown as string[] }))).toEqual([]);
	});
});

describe("filterAndSortServers", () => {
	const alpha = makeServer({
		id: "s1",
		name: "alpha",
		hostname: "a",
		ip_address: "10.0.0.1",
		tags: ["prod"],
		current_cpu: 40,
	});
	const beta = makeServer({
		id: "s2",
		name: "beta",
		hostname: "b",
		ip_address: "10.0.0.2",
		tags: ["dev"],
		status: "offline",
		current_cpu: 10,
	});
	const gamma = makeServer({
		id: "s3",
		name: "gamma",
		hostname: "g",
		ip_address: "192.168.1.5",
		tags: ["prod"],
		status: "pending",
		current_cpu: 70,
	});
	const servers = [gamma, alpha, beta];

	it("matches name, hostname and IP", () => {
		expect(filterAndSortServers(servers, { search: "ALPHA" })).toEqual([alpha]);
		expect(filterAndSortServers(servers, { search: "10.0.0.2" })).toEqual([beta]);
		expect(filterAndSortServers(servers, { search: "192.168" })).toEqual([gamma]);
	});

	it("filters by tag", () => {
		expect(filterAndSortServers(servers, { tag: "prod" })).toEqual([alpha, gamma]);
	});

	it("sorts by name, status and cpu", () => {
		expect(filterAndSortServers(servers, { sort: "name" })).toEqual([alpha, beta, gamma]);
		expect(filterAndSortServers(servers, { sort: "status" })).toEqual([alpha, gamma, beta]);
		expect(filterAndSortServers(servers, { sort: "cpu" })).toEqual([gamma, alpha, beta]);
	});
});

describe("fleetSubtitle", () => {
	it("summarizes an empty fleet", () => {
		expect(fleetSubtitle([])).toBe("No servers connected");
	});

	it("summarizes an all-online fleet with host-only servers", () => {
		const servers = [
			makeServer({ id: "1", orchestrator: "none" }),
			makeServer({ id: "2" }),
			makeServer({ id: "3" }),
			makeServer({ id: "4" }),
			makeServer({ id: "5" }),
		];
		expect(fleetSubtitle(servers)).toBe("5 servers · all online · 1 runs host apps only");
	});

	it("counts the mixed statuses", () => {
		expect(
			fleetSubtitle([makeServer({ id: "1" }), makeServer({ id: "2", status: "offline" })]),
		).toBe("2 servers · 1 online · 1 offline");
	});

	it("pluralizes host-only servers", () => {
		expect(
			fleetSubtitle([
				makeServer({ id: "1", orchestrator: "none" }),
				makeServer({ id: "2", orchestrator: "none" }),
			]),
		).toBe("2 servers · all online · 2 run host apps only");
	});
});

describe("agentVersionNote", () => {
	it("names the dev build", () => {
		const servers = [
			makeServer({ id: "1", name: "a" }),
			makeServer({ id: "2", name: "b" }),
			makeServer({ id: "3", name: "c" }),
			makeServer({ id: "4", name: "d" }),
			makeServer({ id: "5", name: "host-only-e2e", agent_version: "dev" }),
		];
		expect(agentVersionNote(servers, "0.10.0")).toBe(
			"4 agents match the manager version (0.10.0). host-only-e2e runs a dev build.",
		);
	});

	it("reports when every agent matches", () => {
		expect(agentVersionNote([makeServer({ id: "1" }), makeServer({ id: "2" })], "v0.10.0")).toBe(
			"All 2 agents match the manager version (0.10.0).",
		);
	});

	it("uses the singular for a single matching agent", () => {
		expect(agentVersionNote([makeServer()], "0.10.0")).toBe(
			"The agent matches the manager version (0.10.0).",
		);
	});

	it("reports a partial match", () => {
		expect(
			agentVersionNote(
				[makeServer({ id: "1" }), makeServer({ id: "2", agent_version: "0.9.0" })],
				"0.10.0",
			),
		).toBe("1 of 2 agents match the manager version (0.10.0).");
	});

	it("stays hidden without a manager version", () => {
		expect(agentVersionNote([makeServer()], undefined)).toBeNull();
		expect(agentVersionNote([], "0.10.0")).toBeNull();
	});
});

describe("maskCommand", () => {
	it("masks the token value in both forms", () => {
		expect(maskCommand("curl https://m.test/i?token=abc123 | sudo bash")).toBe(
			"curl https://m.test/i?token=•••••••• | sudo bash",
		);
		expect(maskCommand("agent install --token=abc123")).toBe("agent install --token=••••••••");
		expect(maskCommand("curl 'https://m.test/i?token=abc123' | sudo bash")).toBe(
			"curl 'https://m.test/i?token=••••••••' | sudo bash",
		);
	});

	it("keeps a command without a token", () => {
		expect(maskCommand("docker logs -f dockeeper-agent")).toBe("docker logs -f dockeeper-agent");
	});
});

describe("compactNumber", () => {
	it("formats large counts", () => {
		expect(compactNumber(1_900_000)).toBe("1.9M");
		expect(compactNumber(1_900)).toBe("1.9K");
		expect(compactNumber(950)).toBe("950");
	});
});

describe("connectionFacts", () => {
	it("joins the manager facts", () => {
		expect(connectionFacts(makeServer())).toBe(
			"linux/amd64 · Docker 27.3.1 · agent 0.10.0 · 4 cores · 7.8 GB RAM",
		);
	});

	it("omits empty parts", () => {
		expect(
			connectionFacts(
				makeServer({ docker_version: "", agent_version: "", cpu_cores: 0, mem_total: 0 }),
			),
		).toBe("linux/amd64");
	});
});

describe("formatElapsed", () => {
	it("formats minutes and seconds", () => {
		expect(formatElapsed(84)).toBe("1:24");
	});

	it("formats hours", () => {
		expect(formatElapsed(3723)).toBe("1:02:03");
	});
});
