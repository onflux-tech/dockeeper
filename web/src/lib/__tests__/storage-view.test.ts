import { describe, expect, it } from "vitest";
import {
	pickPartitions,
	scheduleLabel,
	volumeDisplayName,
	volumeRows,
	volumeSizeLabel,
	volumeSubtitle,
} from "../storage-view";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	DiskPartition,
	ServerContainer,
	VolumeRecord,
} from "@/types/pocketbase";

const anonymous = "4f1c9e2a7b3d".padEnd(64, "0");

const volume = (name: string, extra: Partial<VolumeRecord> = {}) =>
	({
		id: name,
		name,
		driver: "local",
		size: 0,
		labels: {},
		in_use: false,
		...extra,
	}) as VolumeRecord;

const container = (name: string, volumeName: string, status = "running") =>
	({
		id: name,
		name,
		status,
		volumes: [{ Type: "volume", Name: volumeName }],
	}) as ServerContainer;

const policy = (name: string, extra: Partial<BackupPolicyRecord> = {}) =>
	({
		id: "p-" + name,
		volume: name,
		target_type: "volume",
		schedule: "30 18 * * *",
		enabled: true,
		...extra,
	}) as BackupPolicyRecord;

const record = (name: string, status: string, completed: string, extra = {}) =>
	({
		id: name + completed,
		policy: "p-" + name,
		volume_name: name,
		status,
		completed_at: completed,
		started_at: completed,
		size: 0,
		error: "",
		...extra,
	}) as BackupRecordRecord;

describe("volume labels", () => {
	it("describes the origin and the size", () => {
		const compose = volume("data_pgdata", {
			labels: { "com.docker.compose.project": "data" },
			size: 3 * 1024 ** 3,
		});

		expect(volumeSubtitle(compose)).toBe("local · stack data");
		expect(volumeSizeLabel(compose)).toBe("3.0 GB");
		expect(volumeSizeLabel(volume("old"))).toBe("");
		expect(volumeSubtitle(volume(anonymous))).toBe("local · anonymous");
		expect(volumeSubtitle(volume("x", { labels: { "com.docker.volume.anonymous": "" } }))).toBe(
			"local · anonymous",
		);
		expect(volumeSubtitle(volume("old"))).toBe("local · no labels");
		expect(volumeSubtitle(volume("named", { labels: { team: "a" } }))).toBe("local · named");
		expect(volumeDisplayName(volume(anonymous))).toBe("4f1c9e2a7b3d");
		expect(volumeDisplayName(volume("data_pgdata"))).toBe("data_pgdata");
	});

	it("writes schedules compactly", () => {
		expect(scheduleLabel("30 18 * * *")).toBe("Daily 18:30");
		expect(scheduleLabel("0 2 * * 0")).toBe("Weekly Sun 02:00");
		expect(scheduleLabel("0 * * * *")).toBe("Hourly");
		expect(scheduleLabel("*/7 3 1 * *")).toBe("*/7 3 1 * *");
	});
});

describe("volume backup state without every source", () => {
	const mounted = [container("web", "data")];

	it("does not offer a backup while the policies are unknown", () => {
		const [row] = volumeRows([volume("data")], mounted, [], null, "Couldn't load backups");

		expect(row?.backup).toEqual({ kind: "unknown", reason: "Couldn't load backups" });
	});

	it("does not claim a policy never ran while the history is unknown", () => {
		const [row] = volumeRows([volume("data")], mounted, [policy("data")], null);

		expect(row?.backup).toMatchObject({ kind: "scheduled", lastAt: "", unknownHistory: true });
	});

	it("treats a policy missing from a truncated history as unknown", () => {
		const records = Array.from({ length: 200 }, (_, index) =>
			record("other", "success", `2026-12-01 ${index}`),
		);

		const [row] = volumeRows([volume("data")], mounted, [policy("data")], records);

		expect(row?.backup).toMatchObject({ kind: "scheduled", unknownHistory: true });
	});
});

describe("volumeRows", () => {
	const volumes = [
		volume("orphan"),
		volume("stopped"),
		volume("plain"),
		volume("scheduled"),
		volume("broken"),
		volume(anonymous),
	];
	const containers = [
		container("api", "scheduled"),
		container("api-2", "scheduled"),
		container("db", "broken"),
		container("worker", "plain"),
		container("legacy", "stopped", "exited"),
		container("anon", anonymous),
	];
	const policies = [policy("scheduled"), policy("broken", { schedule: "0 3 * * *" })];
	const records = [
		record("scheduled", "success", "2026-12-01T18:30:00Z", { size: 10 }),
		record("broken", "success", "2026-12-01T03:00:00Z", { size: 5 }),
		record("broken", "failed", "2026-12-02T03:00:00Z", { error: "S3 upload timed out" }),
	];

	it("orders failures, scheduled, running without backup, stopped and unused", () => {
		const rows = volumeRows(volumes, containers, policies, records);

		expect(rows.map((row) => row.volume.name)).toEqual([
			"broken",
			"scheduled",
			anonymous,
			"plain",
			"stopped",
			"orphan",
		]);
		expect(rows[0]?.backup).toMatchObject({
			kind: "failed",
			at: "2026-12-02T03:00:00Z",
			schedule: "0 3 * * *",
			error: "S3 upload timed out",
		});
		expect(rows[1]?.backup).toMatchObject({
			kind: "scheduled",
			lastAt: "2026-12-01T18:30:00Z",
			lastSize: 10,
		});
		expect(rows[1]?.users.map((c) => c.name)).toEqual(["api", "api-2"]);
		expect(rows.find((row) => row.volume.name === "plain")?.backup.kind).toBe("add");
		expect(rows.find((row) => row.volume.name === anonymous)?.backup.kind).toBe("none");
		expect(rows.find((row) => row.volume.name === "stopped")).toMatchObject({
			used: true,
			running: false,
		});
		expect(rows.at(-1)).toMatchObject({ used: false, backup: { kind: "none" } });
	});

	it("ignores host app policies and falls back to in_use without containers", () => {
		const rows = volumeRows(
			[volume("data", { in_use: true })],
			null,
			[policy("data", { target_type: "host_app" })],
			[],
		);

		expect(rows[0]).toMatchObject({ used: true, running: true, users: [] });
		expect(rows[0]?.backup.kind).toBe("add");
	});
});

describe("pickPartitions", () => {
	const part = (mountpoint: string, total: number) => ({ mountpoint, total }) as DiskPartition;

	it("keeps the root and the largest data partition", () => {
		expect(
			pickPartitions([
				part("/boot/efi", 9000),
				part("/", 100),
				part("/snap/x", 8000),
				part("/srv", 50),
				part("/data", 500),
			]).map((p) => p.mountpoint),
		).toEqual(["/", "/data"]);
	});

	it("keeps the first two partitions without a root", () => {
		expect(
			pickPartitions([part("C:\\", 1), part("D:\\", 2), part("E:\\", 3)]).map((p) => p.mountpoint),
		).toEqual(["C:\\", "D:\\"]);
		expect(pickPartitions([])).toEqual([]);
	});
});
