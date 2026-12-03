import type { HostAppRecord, HostProcessRecord } from "@/types/pocketbase";

export type ProcessSegment = "all" | "in_app" | "no_app";
export type ProcessSort = "cpu" | "memory" | "threads" | "name" | "pid";
export type ProcessMetric = "memory" | "cpu";

export interface ProcessGroup {
	name: string;
	count: number;
	value: number;
	other: boolean;
}

export function appSourceLabel(source: HostAppRecord["source"]): string {
	return source === "pm2" ? "PM2" : source;
}

export function processApp(
	process: HostProcessRecord,
	apps: HostAppRecord[],
): HostAppRecord | null {
	return (
		apps.find((app) => (app.pids ?? []).includes(process.pid)) ??
		apps.find((app) => !!process.app && app.name === process.app) ??
		null
	);
}

export function filterProcesses(
	processes: HostProcessRecord[],
	apps: HostAppRecord[],
	segment: ProcessSegment,
	query: string,
): HostProcessRecord[] {
	const needle = query.trim().toLowerCase();
	return processes.filter((process) => {
		const app = processApp(process, apps);
		if (segment === "in_app" && !app) return false;
		if (segment === "no_app" && app) return false;
		if (!needle) return true;
		return [process.name, app?.name, process.app].some((value) =>
			value?.toLowerCase().includes(needle),
		);
	});
}

const COMPARE: Record<ProcessSort, (a: HostProcessRecord, b: HostProcessRecord) => number> = {
	cpu: (a, b) => b.cpu_percent - a.cpu_percent,
	memory: (a, b) => b.mem_bytes - a.mem_bytes,
	threads: (a, b) => b.threads - a.threads,
	name: (a, b) => a.name.localeCompare(b.name),
	pid: (a, b) => a.pid - b.pid,
};

export function sortProcesses(
	processes: HostProcessRecord[],
	key: ProcessSort,
): HostProcessRecord[] {
	return [...processes].sort((a, b) => COMPARE[key](a, b) || a.pid - b.pid);
}

export function memoryShare(bytes: number, total: number): string {
	if (!(total > 0)) return "—";
	const share = (bytes / total) * 100;
	return share > 0 && share < 0.1 ? "<0.1%" : `${share.toFixed(1)}%`;
}

export function topByName(processes: HostProcessRecord[], metric: ProcessMetric): ProcessGroup[] {
	const groups = new Map<string, ProcessGroup>();
	for (const process of processes) {
		const group = groups.get(process.name) ?? {
			name: process.name,
			count: 0,
			value: 0,
			other: false,
		};
		group.count += 1;
		group.value += metric === "memory" ? process.mem_bytes : process.cpu_percent;
		groups.set(process.name, group);
	}
	const sorted = [...groups.values()].sort(
		(a, b) => b.value - a.value || a.name.localeCompare(b.name),
	);
	const rest = sorted.slice(6);
	if (rest.length === 0) return sorted;
	return [
		...sorted.slice(0, 6),
		{
			name: "Other",
			count: rest.reduce((sum, group) => sum + group.count, 0),
			value: rest.reduce((sum, group) => sum + group.value, 0),
			other: true,
		},
	];
}
