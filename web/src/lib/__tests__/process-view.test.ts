import { describe, expect, it } from "vitest";
import {
	filterProcesses,
	memoryShare,
	processApp,
	sortProcesses,
	topByName,
} from "../process-view";
import type { HostAppRecord, HostProcessRecord } from "@/types/pocketbase";

const proc = (pid: number, name: string, extra: Partial<HostProcessRecord> = {}) =>
	({
		id: String(pid),
		pid,
		name,
		app: "",
		cpu_percent: 0,
		mem_bytes: 0,
		threads: 1,
		...extra,
	}) as HostProcessRecord;

const apps = [
	{ id: "a1", name: "webhook-relay", source: "pm2", pids: [7] },
	{ id: "a2", name: "docker.service", source: "systemd", pids: [] },
] as unknown as HostAppRecord[];

describe("process view", () => {
	it("finds the owning app by pid and then by name", () => {
		expect(processApp(proc(7, "node"), apps)?.id).toBe("a1");
		expect(processApp(proc(8, "dockerd", { app: "docker.service" }), apps)?.id).toBe("a2");
		expect(processApp(proc(9, "node"), apps)).toBeNull();
	});

	it("filters by ownership and text", () => {
		const rows = [proc(7, "node"), proc(9, "postgres"), proc(10, "redis")];

		expect(filterProcesses(rows, apps, "in_app", "").map((p) => p.pid)).toEqual([7]);
		expect(filterProcesses(rows, apps, "no_app", "").map((p) => p.pid)).toEqual([9, 10]);
		expect(filterProcesses(rows, apps, "all", "relay").map((p) => p.pid)).toEqual([7]);
		expect(filterProcesses(rows, apps, "all", "POST").map((p) => p.pid)).toEqual([9]);
	});

	it("sorts by the chosen column", () => {
		const rows = [
			proc(3, "b", { cpu_percent: 1, mem_bytes: 30, threads: 2 }),
			proc(1, "c", { cpu_percent: 3, mem_bytes: 10, threads: 9 }),
			proc(2, "a", { cpu_percent: 2, mem_bytes: 20, threads: 5 }),
		];
		const pids = (key: Parameters<typeof sortProcesses>[1]) =>
			sortProcesses(rows, key).map((p) => p.pid);

		expect(pids("cpu")).toEqual([1, 2, 3]);
		expect(pids("memory")).toEqual([3, 2, 1]);
		expect(pids("threads")).toEqual([1, 2, 3]);
		expect(pids("name")).toEqual([2, 3, 1]);
		expect(pids("pid")).toEqual([1, 2, 3]);
	});

	it("reports memory as a share of the host", () => {
		expect(memoryShare(5, 100)).toBe("5.0%");
		expect(memoryShare(1, 100_000)).toBe("<0.1%");
		expect(memoryShare(5, 0)).toBe("—");
	});

	it("groups by name, keeping six and the rest as Other", () => {
		const rows = ["a", "b", "c", "d", "e", "f", "g", "h"].flatMap((name, i) => [
			proc(i * 2, name, { mem_bytes: 100 - i }),
			proc(i * 2 + 1, name, { mem_bytes: 1 }),
		]);

		const groups = topByName(rows, "memory");

		expect(groups.map((g) => g.name)).toEqual(["a", "b", "c", "d", "e", "f", "Other"]);
		expect(groups[0]).toEqual({ name: "a", count: 2, value: 101, other: false });
		expect(groups.at(-1)).toEqual({ name: "Other", count: 4, value: 189, other: true });
	});
});
