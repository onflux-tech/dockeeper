import { describeCron, formatBytes } from "@/lib/format";
import { formatClock } from "@/lib/overview";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	HealthCheckRecord,
	HostAppMetricRecord,
	HostAppRecord,
} from "@/types/pocketbase";

export type AppMetricRange = "1h" | "24h" | "7d";

export interface AppMetricPoint {
	timestamp: string;
	cpu_percent: number;
	mem_bytes: number;
	restarts: number;
}

export interface AppMetricBucket {
	height: number;
	value: number;
	valueLabel: string;
	clock: string;
	hasData: boolean;
}

export const APP_METRIC_SLOTS = 48;

export function appSourceSubtitle(app: HostAppRecord): string {
	if (app.source === "pm2") {
		const idPart = app.pm_id ? `pm2 id ${app.pm_id}` : "pm2";
		return app.cwd ? `${idPart} · ${app.cwd}` : idPart;
	}
	if (app.source === "systemd") {
		return app.unit || app.name;
	}
	return app.exec_path || app.cwd || "process";
}

export function appHeaderSubtitle(app: HostAppRecord, uptimeLabel: string): string {
	const parts: string[] = [];
	if (app.source === "pm2") {
		parts.push(app.pm_id ? `PM2 id ${app.pm_id}` : "PM2");
	} else if (app.source === "systemd") {
		parts.push(app.unit || "systemd");
	} else {
		parts.push("process");
	}
	if (app.user) {
		parts.push(`user ${app.user}`);
	}
	if (uptimeLabel && uptimeLabel !== "—") {
		parts.push(`up ${uptimeLabel}`);
	}
	return parts.join(" · ");
}

export function formatAppPorts(ports: number[] | undefined, maxInline = 1): {
	primary: string;
	extra: number;
	all: string[];
} {
	if (!ports || ports.length === 0) {
		return { primary: "—", extra: 0, all: [] };
	}
	const list = ports.map((p) => `${p}/tcp`);
	return {
		primary: list.slice(0, maxInline).join(", "),
		extra: Math.max(0, list.length - maxInline),
		all: list,
	};
}

export function matchAppHealthChecks(
	checks: HealthCheckRecord[],
	app: Pick<HostAppRecord, "server" | "source" | "name">,
): HealthCheckRecord[] {
	return checks.filter(
		(c) =>
			c.target_type === "host_app" &&
			c.server === app.server &&
			c.app_source === app.source &&
			c.app_name === app.name,
	);
}

export function matchAppBackupPolicies(
	policies: BackupPolicyRecord[],
	app: Pick<HostAppRecord, "server" | "source" | "name">,
): BackupPolicyRecord[] {
	return policies.filter(
		(p) =>
			p.target_type === "host_app" &&
			p.server === app.server &&
			p.app_source === app.source &&
			p.app_name === app.name,
	);
}

export function matchAppBackupRecords(
	records: BackupRecordRecord[],
	app: Pick<HostAppRecord, "server" | "source" | "name">,
): BackupRecordRecord[] {
	return records.filter(
		(r) =>
			r.target_type === "host_app" &&
			r.server === app.server &&
			r.app_source === app.source &&
			r.app_name === app.name,
	);
}

export function formatBackupScheduleShort(schedule: string): string {
	const desc = describeCron(schedule);
	return desc.replace(/^Daily at /, "daily ").replace(/^Weekly on /, "weekly ");
}

export function rangeHours(range: AppMetricRange): number {
	if (range === "1h") return 1;
	if (range === "7d") return 168;
	return 24;
}

export function computeRestartDeltas(points: AppMetricPoint[]): number[] {
	if (points.length === 0) return [];
	const deltas: number[] = [0];
	for (let i = 1; i < points.length; i++) {
		const prev = points[i - 1].restarts ?? 0;
		const curr = points[i].restarts ?? 0;
		deltas.push(curr > prev ? curr - prev : 0);
	}
	return deltas;
}

export function totalRestartDeltas(points: AppMetricPoint[]): number {
	const deltas = computeRestartDeltas(points);
	let sum = 0;
	for (const d of deltas) sum += d;
	return sum;
}

export function mapHostAppMetricRecord(r: HostAppMetricRecord): AppMetricPoint {
	return {
		timestamp: r.timestamp,
		cpu_percent: r.cpu_percent ?? 0,
		mem_bytes: r.mem_bytes ?? 0,
		restarts: r.restarts ?? 0,
	};
}

export function bucketHostAppMetrics(
	points: AppMetricPoint[],
	range: AppMetricRange,
	kind: "cpu" | "memory" | "restarts",
	nowMs = Date.now(),
	maxBarPx = 56,
): { buckets: AppMetricBucket[]; scaleMax: number } {
	const windowMs = rangeHours(range) * 3600 * 1000;
	const startMs = nowMs - windowMs;
	const slotMs = windowMs / APP_METRIC_SLOTS;
	const deltas = kind === "restarts" ? computeRestartDeltas(points) : [];

	const slotValues = Array.from({ length: APP_METRIC_SLOTS }, () => ({
		value: 0,
		hasData: false,
		timestamp: "",
	}));

	for (let i = 0; i < points.length; i++) {
		const pt = points[i];
		const normalized = pt.timestamp.includes(" ") ? pt.timestamp.replace(" ", "T") : pt.timestamp;
		const ts = new Date(normalized).getTime();
		if (Number.isNaN(ts)) continue;
		const idx = Math.min(
			APP_METRIC_SLOTS - 1,
			Math.max(0, Math.floor((ts - startMs) / slotMs)),
		);
		const slot = slotValues[idx];
		slot.hasData = true;
		slot.timestamp = pt.timestamp;
		if (kind === "cpu") {
			slot.value = Math.max(slot.value, pt.cpu_percent);
		} else if (kind === "memory") {
			slot.value = Math.max(slot.value, pt.mem_bytes);
		} else {
			slot.value += deltas[i] ?? 0;
		}
	}

	let rawMax = 0;
	for (const s of slotValues) {
		if (s.value > rawMax) rawMax = s.value;
	}
	const scaleMax =
		kind === "cpu"
			? Math.max(5, Math.ceil(rawMax))
			: kind === "memory"
				? Math.max(1024 * 1024, Math.ceil(rawMax * 1.15))
				: Math.max(2, rawMax);

	const buckets: AppMetricBucket[] = slotValues.map((slot, idx) => {
		const fallbackTime = new Date(startMs + (idx + 0.5) * slotMs).toISOString();
		const clock = formatClock(slot.timestamp || fallbackTime);
		const valueLabel =
			kind === "cpu"
				? `${slot.value.toFixed(1)}%`
				: kind === "memory"
					? formatBytes(slot.value, 0)
					: `${slot.value}`;
		const height = !slot.hasData
			? 0
			: slot.value <= 0
				? 2
				: Math.max(3, Math.min(maxBarPx, Math.round((slot.value / scaleMax) * maxBarPx)));
		return {
			height,
			value: slot.value,
			valueLabel,
			clock,
			hasData: slot.hasData,
		};
	});

	return { buckets, scaleMax };
}
