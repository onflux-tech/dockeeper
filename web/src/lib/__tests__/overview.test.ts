import { describe, expect, it } from "vitest";
import type {
	AlertRuleRecord,
	BackupPolicyRecord,
	BackupRecordRecord,
	BlackoutWindowRecord,
	HealthCheckRecord,
	NotificationChannelRecord,
	ServerRecord,
} from "@/types/pocketbase";
import type { ContainerSummary } from "@/hooks/use-containers";
import type { User } from "@/hooks/use-users";
import {
	FAILURE_MESSAGES,
	OVERVIEW_RANGES,
	buildAttentionItems,
	buildOverviewCounts,
	buildSetupSteps,
	buildUpNextItems,
	countLabel,
	formatClock,
	formatEta,
	formatSince,
	groupUpNextItems,
	nextCronOccurrence,
	overviewSubtitle,
	percentTone,
	rangeSince,
	rangeTriggerLabel,
	setupProgress,
	setupSummary,
} from "../overview";

const NOW = new Date("2026-11-30T12:00:00Z");

function makeServer(
	id: string,
	name: string,
	status: ServerRecord["status"] = "online",
): ServerRecord {
	return {
		id,
		name,
		status,
		orchestrator: "docker",
		last_seen: "2026-11-30T11:58:00Z",
		current_cpu: 12,
		current_ram: 30,
		current_disk: 40,
		uptime_seconds: 3600,
	} as ServerRecord;
}

function makeAlert(overrides: Partial<AlertRuleRecord>): AlertRuleRecord {
	return {
		id: "alert-1",
		name: "High CPU",
		enabled: true,
		state: "firing",
		target_type: "server",
		target_id: "s1",
		last_triggered: "2026-11-30T11:00:00Z",
		...overrides,
	} as AlertRuleRecord;
}

function makeCheck(overrides: Partial<HealthCheckRecord>): HealthCheckRecord {
	return {
		id: "check-1",
		name: "API health",
		server: "s1",
		enabled: true,
		status: "unhealthy",
		consecutive_failures: 3,
		auto_restart: false,
		last_check_at: "2026-11-30T11:55:00Z",
		...overrides,
	} as HealthCheckRecord;
}

function makePolicy(overrides: Partial<BackupPolicyRecord>): BackupPolicyRecord {
	return {
		id: "policy-1",
		volume: "data",
		server: "s1",
		schedule: "0 2 * * *",
		retention_days: 7,
		enabled: true,
		target_type: "volume",
		app_name: "",
		...overrides,
	} as BackupPolicyRecord;
}

function makeBackup(overrides: Partial<BackupRecordRecord>): BackupRecordRecord {
	return {
		id: "backup-1",
		policy: "policy-1",
		volume_name: "data",
		server: "s1",
		status: "failed",
		started_at: "2026-11-30T11:30:00Z",
		error: "s3 timeout",
		...overrides,
	} as BackupRecordRecord;
}

function makeBlackout(overrides: Partial<BlackoutWindowRecord>): BlackoutWindowRecord {
	return {
		id: "blackout-1",
		name: "Nightly maintenance",
		start_time: "2026-11-30 02:00:00.000Z",
		end_time: "2026-11-30 03:00:00.000Z",
		recurring: true,
		recurrence_rule: "",
		duration_minutes: 60,
		server_ids: [],
		enabled: true,
		...overrides,
	} as BlackoutWindowRecord;
}

const EMPTY_SUMMARY: ContainerSummary = {
	total: 0,
	running: 0,
	stopped: 0,
	by_server: {},
	server_by_container: {},
};

describe("overview ranges", () => {
	it("maps each range to its window and trigger label", () => {
		expect(rangeSince("1h", NOW).toISOString()).toBe("2026-11-30T11:00:00.000Z");
		expect(rangeSince("7d", NOW).toISOString()).toBe("2026-11-23T12:00:00.000Z");
		expect(rangeTriggerLabel("24h")).toBe("Last 24 hours");
		expect(OVERVIEW_RANGES.map((r) => r.value)).toEqual(["1h", "6h", "24h", "7d"]);
	});
});

describe("nextCronOccurrence", () => {
	it("finds the next UTC daily occurrence", () => {
		const next = nextCronOccurrence("0 2 * * *", new Date("2026-11-30T12:00:00Z"));
		expect(next?.toISOString()).toBe("2026-12-01T02:00:00.000Z");
	});

	it("supports step values, day names and the dom/dow OR", () => {
		expect(nextCronOccurrence("*/5 * * * *", new Date("2026-11-30T12:01:00Z"))?.toISOString()).toBe(
			"2026-11-30T12:05:00.000Z",
		);
		expect(nextCronOccurrence("0 2 * * MON", new Date("2026-11-30T12:00:00Z"))?.getUTCDay()).toBe(
			1,
		);
		expect(nextCronOccurrence("0 0 1 * MON", new Date("2026-11-30T12:00:00Z"))?.toISOString()).toBe(
			"2026-12-01T00:00:00.000Z",
		);
		expect(
			nextCronOccurrence("5/15 * * * *", new Date("2026-11-30T12:01:00Z"))?.toISOString(),
		).toBe("2026-11-30T12:05:00.000Z");
		expect(nextCronOccurrence("0 0 1 * 5/1", new Date("2026-12-05T12:00:00Z"))?.toISOString()).toBe(
			"2026-12-11T00:00:00.000Z",
		);
		expect(nextCronOccurrence("nope", new Date())).toBeNull();
	});
});

describe("buildOverviewCounts", () => {
	it("computes the alert KPI with server, container and event rules", () => {
		const counts = buildOverviewCounts({
			servers: [makeServer("s1", "alpha")],
			containers: EMPTY_SUMMARY,
			alerts: [
				makeAlert({ id: "a1" }),
				makeAlert({ id: "a2", target_type: "container", target_id: "c1" }),
				makeAlert({ id: "a3", target_type: "" as AlertRuleRecord["target_type"], target_id: "" }),
			],
			backups: [],
			serverByContainer: { c1: "s1" },
			since: rangeSince("24h", NOW),
			nextBackup: null,
		});

		expect(counts.alerts.firing).toBe(3);
		expect(counts.alerts.servers).toBe(1);
		expect(counts.alerts.unresolved).toBe(1);
	});

	it("computes the container and offline counts", () => {
		const counts = buildOverviewCounts({
			servers: [
				makeServer("s1", "alpha"),
				makeServer("s2", "beta"),
				makeServer("s3", "gamma", "offline"),
				makeServer("s4", "delta", "pending"),
			],
			containers: {
				total: 10,
				running: 8,
				stopped: 2,
				by_server: { s1: 6, s2: 4 },
				server_by_container: { c1: "s1" },
			},
			alerts: [],
			backups: [makeBackup({ status: "success" }), makeBackup({ id: "backup-2" })],
			serverByContainer: {},
			since: rangeSince("24h", NOW),
			nextBackup: null,
		});

		expect(counts.servers.total).toBe(4);
		expect(counts.servers.online).toBe(2);
		expect(counts.servers.capped).toBe(false);
		expect(counts.servers.notOnline.map((s) => s.id)).toEqual(["s3", "s4"]);
		expect(counts.containers).toEqual({
			total: 10,
			running: 8,
			stopped: 2,
			byServer: { s1: 6, s2: 4 },
			offline: null,
		});
		expect(counts.backups).toMatchObject({ total: 2, succeeded: 1, failed: 1, capped: false });
	});

	it("summarizes the most recent offline server with known containers", () => {
		const counts = buildOverviewCounts({
			servers: [
				makeServer("s1", "alpha"),
				{ ...makeServer("s2", "beta", "offline"), last_seen: "2026-11-30T10:00:00Z" },
				{ ...makeServer("s3", "gamma", "offline"), last_seen: "2026-11-30T09:00:00Z" },
			],
			containers: {
				total: 20,
				running: 18,
				stopped: 2,
				by_server: { s1: 12, s2: 5, s3: 3 },
				server_by_container: {},
			},
			alerts: [],
			backups: [],
			serverByContainer: {},
			since: rangeSince("24h", NOW),
			nextBackup: null,
		});

		expect(counts.containers.offline).toEqual({
			name: "beta",
			containers: 5,
			more: 1,
			lastSeen: "2026-11-30T10:00:00Z",
		});
	});

	it("skips alerts older than the range and keeps untriggered rules", () => {
		const counts = buildOverviewCounts({
			servers: [makeServer("s1", "alpha")],
			containers: EMPTY_SUMMARY,
			alerts: [
				makeAlert({ id: "old", last_triggered: "2026-11-28T10:00:00Z" }),
				makeAlert({ id: "new", last_triggered: undefined }),
				makeAlert({ id: "off", enabled: false }),
				makeAlert({ id: "ok", last_triggered: "2026-11-30T11:30:00Z" }),
			],
			backups: [],
			serverByContainer: {},
			since: rangeSince("24h", NOW),
			nextBackup: null,
		});

		expect(counts.alerts.firing).toBe(2);
	});

	it("caps servers at 500 and alerts/backups at 200", () => {
		const servers = Array.from({ length: 500 }, (_, i) => makeServer(`s${i}`, `server-${i}`));
		const alerts = Array.from({ length: 200 }, (_, i) => makeAlert({ id: `a${i}` }));
		const backups = Array.from({ length: 200 }, (_, i) => makeBackup({ id: `b${i}` }));

		const counts = buildOverviewCounts({
			servers,
			containers: EMPTY_SUMMARY,
			alerts,
			backups,
			serverByContainer: {},
			since: rangeSince("24h", NOW),
			nextBackup: null,
		});

		expect(counts.servers.capped).toBe(true);
		expect(counts.alerts.capped).toBe(true);
		expect(counts.backups.capped).toBe(true);
		expect(countLabel(counts.servers.online, counts.servers.capped)).toBe("500+");
		expect(countLabel(counts.alerts.firing, counts.alerts.capped)).toBe("200+");
	});

	it("keeps the next backup eta in the counts", () => {
		const counts = buildOverviewCounts({
			servers: [],
			containers: EMPTY_SUMMARY,
			alerts: [],
			backups: [],
			serverByContainer: {},
			since: rangeSince("24h", NOW),
			nextBackup: {
				id: "policy-1",
				kind: "backup",
				title: "data backup",
				meta: "alpha · Daily at 02:00 · keeps 7 days",
				at: new Date("2026-11-30T13:48:00Z"),
				clock: "10:48",
				eta: "1h 48m",
				policyId: "policy-1",
				serverId: "s1",
			},
		});

		expect(counts.backups.next?.eta).toBe("1h 48m");
	});
});

describe("buildAttentionItems", () => {
	it("builds and orders attention items", () => {
		const items = buildAttentionItems({
			alerts: [
				makeAlert({
					id: "a1",
					name: "High CPU",
					target_id: "s1",
					last_triggered: "2026-11-30T11:58:00Z",
				}),
			],
			healthChecks: [makeCheck({ id: "h1", last_check_at: "2026-11-30T11:55:00Z" })],
			backups: [makeBackup({ id: "b1", started_at: "2026-11-30T11:30:00Z" })],
			servers: [makeServer("s1", "alpha")],
			serverByContainer: {},
			since: rangeSince("24h", NOW),
			now: NOW,
		});

		expect(items.map((i) => i.kind)).toEqual(["alert", "health", "backup"]);
		expect(items[0]).toMatchObject({
			title: "High CPU on alpha",
			href: "/servers/s1",
			hrefKind: "server",
			serverId: "s1",
		});
		expect(items[1]).toMatchObject({
			title: "Health check failing · API health",
			meta: "alpha · 3 failed checks · auto-restart is off",
			href: "/health-checks?server=s1",
		});
		expect(items[2]).toMatchObject({
			title: "Backup failed · data",
			meta: "alpha · s3 timeout · 30m ago",
			href: "/backups?server=s1",
			policyId: "policy-1",
		});
	});

	it("keeps the alert meta clean without a trigger time", () => {
		const items = buildAttentionItems({
			alerts: [makeAlert({ id: "a1", name: "High CPU", last_triggered: undefined })],
			healthChecks: [],
			backups: [],
			servers: [makeServer("s1", "alpha")],
			serverByContainer: {},
			since: rangeSince("24h", NOW),
			now: NOW,
		});

		expect(items[0].meta).toBe("Alert rule firing");
	});
});

describe("buildUpNextItems", () => {
	it("builds a weekly UTC blackout and a backup policy", () => {
		const { items, invalidSchedules } = buildUpNextItems({
			policies: [
				makePolicy({ id: "policy-1" }),
				makePolicy({ id: "policy-2", volume: "logs", schedule: "nope" }),
			],
			blackouts: [makeBlackout({ id: "blackout-1" })],
			backups: [makeBackup({ policy: "policy-1", status: "failed" })],
			servers: [makeServer("s1", "alpha")],
			now: NOW,
		});

		expect(invalidSchedules).toBe(1);
		expect(items.map((i) => i.kind)).toEqual(["backup", "blackout"]);
		expect(items[0]).toMatchObject({
			kind: "backup",
			title: "data backup",
			meta: "alpha · last run failed",
			failed: true,
			policyId: "policy-1",
			serverId: "s1",
		});
		expect(items[0].at.toISOString()).toBe("2026-12-01T02:00:00.000Z");
		expect(items[1]).toMatchObject({
			kind: "blackout",
			title: "Nightly maintenance",
			meta: "All servers · alerts muted",
		});
		expect(items[1].at.toISOString()).toBe("2026-12-07T02:00:00.000Z");
		expect(items[1].endAt?.toISOString()).toBe("2026-12-07T03:00:00.000Z");
	});

	it("skips disabled sources and non-recurring windows outside the window", () => {
		const { items } = buildUpNextItems({
			policies: [makePolicy({ enabled: false })],
			blackouts: [
				makeBlackout({ id: "later", recurring: false, start_time: "2026-12-20 02:00:00.000Z" }),
			],
			backups: [],
			servers: [makeServer("s1", "alpha")],
			now: NOW,
		});

		expect(items).toEqual([]);
	});
});

describe("groupUpNextItems", () => {
	it("groups Up next by local day", () => {
		const today = new Date(2026, 10, 30, 20, 0);
		const tonight = new Date(2026, 11, 1, 2, 0);
		const thisWeek = new Date(2026, 11, 2, 10, 0);
		const base = {
			kind: "backup" as const,
			meta: "",
			clock: "",
			eta: "",
		};

		const groups = groupUpNextItems(
			[
				{ ...base, id: "a", title: "today", at: today },
				{ ...base, id: "b", title: "tonight", at: tonight },
				{ ...base, id: "c", title: "week", at: thisWeek },
			],
			new Date(2026, 10, 30, 12, 0),
		);

		expect(groups.map((g) => g.label)).toEqual(["Today", "Tonight", "This week"]);
		expect(groups.map((g) => g.items.length)).toEqual([1, 1, 1]);
	});
});

describe("buildSetupSteps", () => {
	it("derives enabled setup steps and unknown channels/users", () => {
		const servers = [makeServer("s1", "alpha")];
		const channels = [
			{ id: "c1", enabled: true } as NotificationChannelRecord,
			{ id: "c2", enabled: false } as NotificationChannelRecord,
		];
		const users = [{ id: "u1", enabled: true } as User, { id: "u2", enabled: true } as User];
		const alerts = [
			makeAlert({ id: "a1", enabled: true }),
			makeAlert({ id: "a2", enabled: false }),
		];
		const policies = [makePolicy({ enabled: true })];

		const steps = buildSetupSteps({
			servers,
			channels,
			users,
			alerts,
			policies,
			channelsAvailable: true,
			usersAvailable: true,
		});

		expect(steps.map((s) => s.id)).toEqual(["server", "channel", "team", "alerts", "backups"]);
		expect(steps.every((s) => s.status === "done")).toBe(true);
		expect(steps[1].capabilities).toEqual(["notifications.manage", "alerts.view"]);
		expect(setupProgress(steps)).toBe(5);
		expect(setupSummary(steps)).toBe(
			"Servers, alert rules, team, notification channels and backups are set up",
		);

		const unknown = buildSetupSteps({
			servers,
			channels: undefined,
			users: undefined,
			alerts,
			policies,
			channelsAvailable: false,
			usersAvailable: false,
		});
		expect(unknown[1].status).toBe("unknown");
		expect(unknown[2].status).toBe("unknown");
	});

	it("handles a single set-up step", () => {
		const serversOnly = buildSetupSteps({
			servers: [makeServer("s1", "alpha")],
			channels: [],
			users: [],
			alerts: [],
			policies: [],
			channelsAvailable: true,
			usersAvailable: true,
		});
		expect(setupSummary(serversOnly.filter((step) => step.status === "done"))).toBe(
			"Servers are set up",
		);

		const teamOnly = buildSetupSteps({
			servers: [],
			channels: [],
			users: [{ id: "u1", enabled: true } as User, { id: "u2", enabled: true } as User],
			alerts: [],
			policies: [],
			channelsAvailable: true,
			usersAvailable: true,
		});
		expect(setupSummary(teamOnly.filter((step) => step.id === "team"))).toBe("team is set up");
	});
});

describe("overviewSubtitle", () => {
	it("derives the subtitle in all six states", () => {
		expect(
			overviewSubtitle({
				firstRun: true,
				attention: 0,
				scheduled: 0,
				attentionFailed: false,
				schedulesFailed: false,
			}),
		).toBe("Nothing to watch yet. Connect a server and this page fills in.");
		expect(
			overviewSubtitle({
				firstRun: false,
				attention: 0,
				scheduled: 0,
				attentionFailed: false,
				schedulesFailed: false,
			}),
		).toBe("All clear");
		expect(
			overviewSubtitle({
				firstRun: false,
				attention: 1,
				scheduled: 0,
				attentionFailed: false,
				schedulesFailed: false,
			}),
		).toBe("1 needs attention now");
		expect(
			overviewSubtitle({
				firstRun: false,
				attention: 3,
				scheduled: 5,
				attentionFailed: false,
				schedulesFailed: false,
			}),
		).toBe("3 need attention now · 5 scheduled in the next 7 days");
		expect(
			overviewSubtitle({
				firstRun: false,
				attention: 0,
				scheduled: 0,
				attentionFailed: true,
				schedulesFailed: false,
			}),
		).toBe("Some sources unavailable");
		expect(
			overviewSubtitle({
				firstRun: false,
				attention: 0,
				scheduled: 0,
				attentionFailed: false,
				schedulesFailed: true,
			}),
		).toBe("All clear · schedules unavailable");
	});
});

describe("formatters", () => {
	it("formats eta and since", () => {
		expect(formatEta(new Date("2026-11-30T13:48:00Z"), NOW)).toBe("1h 48m");
		expect(formatClock(new Date(2026, 10, 30, 14, 2))).toBe("14:02");
		expect(formatSince(new Date(2026, 10, 30, 14, 2), new Date(2026, 10, 30, 15, 0))).toBe(
			"since 14:02",
		);
		expect(formatSince(new Date(2026, 10, 29, 22, 0), new Date(2026, 10, 30, 15, 0))).toBe(
			"since 29/11",
		);
	});
});

describe("percentTone", () => {
	it("maps percent tones", () => {
		expect(percentTone(6.6)).toBe("primary");
		expect(percentTone(79.2)).toBe("warning");
		expect(percentTone(85)).toBe("destructive");
	});
});

describe("FAILURE_MESSAGES", () => {
	it("exposes the partial failure messages", () => {
		expect(FAILURE_MESSAGES.alerts).toContain("firing alerts may be missing");
		expect(FAILURE_MESSAGES.health).toContain("failing checks may be missing");
		expect(FAILURE_MESSAGES.backups).toContain("failed runs may be missing");
		expect(FAILURE_MESSAGES.policies).toBe("Backup schedules couldn't be checked");
		expect(FAILURE_MESSAGES.blackouts).toBe("Maintenance windows couldn't be checked");
	});
});
