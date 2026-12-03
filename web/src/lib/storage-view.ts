import { asRecord, byContainerName, mountedVolumes, parseJson } from "@/lib/container-view";
import { describeCron, formatBytes } from "@/lib/format";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	DiskPartition,
	ServerContainer,
	VolumeRecord,
} from "@/types/pocketbase";

export const BACKUP_RECORDS_LIMIT = 200;

const ANONYMOUS_NAME = /^[0-9a-f]{64}$/;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type VolumeBackup =
	| { kind: "failed"; policy: BackupPolicyRecord; schedule: string; at: string; error: string }
	| {
			kind: "scheduled";
			policy: BackupPolicyRecord;
			schedule: string;
			lastAt: string;
			lastSize: number;
			unknownHistory?: boolean;
	  }
	| { kind: "unknown"; reason: string }
	| { kind: "add" }
	| { kind: "none" };

export interface VolumeRow {
	volume: VolumeRecord;
	users: ServerContainer[];
	used: boolean;
	running: boolean;
	backup: VolumeBackup;
}

function labelsOf(volume: VolumeRecord): Record<string, unknown> {
	return asRecord(parseJson(volume.labels)) ?? {};
}

export function isAnonymousVolume(volume: VolumeRecord): boolean {
	return (
		Object.hasOwn(labelsOf(volume), "com.docker.volume.anonymous") ||
		ANONYMOUS_NAME.test(volume.name)
	);
}

export function volumeDisplayName(volume: VolumeRecord): string {
	return ANONYMOUS_NAME.test(volume.name) ? volume.name.slice(0, 12) : volume.name;
}

export function volumeOrigin(volume: VolumeRecord): string {
	if (isAnonymousVolume(volume)) return "anonymous";
	const labels = labelsOf(volume);
	const project = labels["com.docker.compose.project"];
	if (typeof project === "string" && project) return `stack ${project}`;
	return Object.keys(labels).length === 0 ? "no labels" : "named";
}

export function volumeSubtitle(volume: VolumeRecord): string {
	return [volume.driver || "local", volumeOrigin(volume)].join(" · ");
}

export function volumeSizeLabel(volume: VolumeRecord): string {
	return volume.size > 0 ? formatBytes(volume.size) : "";
}

export function scheduleLabel(cron: string): string {
	const parts = cron.trim().split(/\s+/);
	if (parts.length !== 5) return cron;
	const [minute, hour, day, month, weekday] = parts as [string, string, string, string, string];
	if (day !== "*" || month !== "*") return describeCron(cron);
	if (/^\d+$/.test(minute) && hour === "*" && weekday === "*") return "Hourly";
	if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour)) return describeCron(cron);
	const time = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
	if (weekday === "*") return `Daily ${time}`;
	const name = WEEKDAYS[Number(weekday)];
	return name ? `Weekly ${name} ${time}` : describeCron(cron);
}

function newestFirst(a: BackupRecordRecord, b: BackupRecordRecord): number {
	return (b.completed_at || b.started_at).localeCompare(a.completed_at || a.started_at);
}

function volumeBackup(
	volume: VolumeRecord,
	expectsBackup: boolean,
	policies: BackupPolicyRecord[],
	records: BackupRecordRecord[] | null,
): VolumeBackup {
	const policy = policies.find(
		(item) => item.target_type !== "host_app" && item.volume === volume.name,
	);
	if (!policy) {
		return expectsBackup && !isAnonymousVolume(volume) ? { kind: "add" } : { kind: "none" };
	}
	const history = (records ?? []).filter((record) => record.policy === policy.id).sort(newestFirst);
	const latest = history.find(
		(record) => record.status === "failed" || record.status === "success",
	);
	if (latest?.status === "failed") {
		return {
			kind: "failed",
			policy,
			schedule: policy.schedule,
			at: latest.completed_at || latest.started_at,
			error: latest.error,
		};
	}
	return {
		kind: "scheduled",
		policy,
		schedule: policy.schedule,
		lastAt: latest ? latest.completed_at || latest.started_at : "",
		lastSize: latest?.size ?? 0,
		...(!latest && (records === null || records.length >= BACKUP_RECORDS_LIMIT)
			? { unknownHistory: true }
			: {}),
	};
}

function rank(row: VolumeRow): number {
	if (row.backup.kind === "failed") return 0;
	if (row.backup.kind === "scheduled") return 1;
	if (!row.used) return 4;
	return row.running ? 2 : 3;
}

export function volumeRows(
	volumes: VolumeRecord[],
	containers: ServerContainer[] | null,
	policies: BackupPolicyRecord[],
	records: BackupRecordRecord[] | null,
	unavailable?: string,
): VolumeRow[] {
	const rows = volumes.map((volume) => {
		const users = (containers ?? [])
			.filter((container) => mountedVolumes(container).includes(volume.name))
			.sort(
				(a, b) =>
					Number(b.status === "running") - Number(a.status === "running") || byContainerName(a, b),
			);
		const used = containers ? users.length > 0 : volume.in_use;
		const running = containers ? users.some((c) => c.status === "running") : volume.in_use;
		return {
			volume,
			users,
			used,
			running,
			backup: unavailable
				? ({ kind: "unknown", reason: unavailable } as const)
				: volumeBackup(volume, running, policies, records),
		};
	});
	return rows.sort(
		(a, b) =>
			rank(a) - rank(b) || volumeDisplayName(a.volume).localeCompare(volumeDisplayName(b.volume)),
	);
}

export function pickPartitions(partitions: DiskPartition[]): DiskPartition[] {
	const root = partitions.find((partition) => partition.mountpoint === "/");
	if (!root) return partitions.slice(0, 2);
	const data = partitions
		.filter(
			(p) => p !== root && !p.mountpoint.startsWith("/boot") && !p.mountpoint.startsWith("/snap"),
		)
		.sort((a, b) => b.total - a.total)[0];
	return data ? [root, data] : [root];
}
