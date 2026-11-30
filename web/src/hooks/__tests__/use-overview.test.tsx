import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertRuleRecord, BackupPolicyRecord, BackupRecordRecord, BlackoutWindowRecord, HealthCheckRecord, NotificationChannelRecord, ServerRecord } from "@/types/pocketbase";
import type { User } from "@/hooks/use-users";
import { useAlertRules } from "@/hooks/use-alerts";
import { useBackupPolicies, useBackupRecords } from "@/hooks/use-backups";
import { useContainerSummary } from "@/hooks/use-containers";
import { useEvents } from "@/hooks/use-events";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useNotificationChannels } from "@/hooks/use-notifications";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServers } from "@/hooks/use-servers";
import { useBlackoutWindows } from "@/hooks/use-settings";
import { useUsers } from "@/hooks/use-users";
import { useOverview } from "../use-overview";

vi.mock("@/hooks/use-servers", () => ({ useServers: vi.fn() }));
vi.mock("@/hooks/use-containers", () => ({ useContainerSummary: vi.fn() }));
vi.mock("@/hooks/use-alerts", () => ({ useAlertRules: vi.fn() }));
vi.mock("@/hooks/use-health-checks", () => ({ useHealthChecks: vi.fn() }));
vi.mock("@/hooks/use-events", () => ({ useEvents: vi.fn() }));
vi.mock("@/hooks/use-backups", () => ({
	useBackupRecords: vi.fn(),
	useBackupPolicies: vi.fn(),
}));
vi.mock("@/hooks/use-settings", () => ({ useBlackoutWindows: vi.fn() }));
vi.mock("@/hooks/use-notifications", () => ({ useNotificationChannels: vi.fn() }));
vi.mock("@/hooks/use-users", () => ({ useUsers: vi.fn() }));
vi.mock("@/hooks/use-permissions", () => ({ useHasCapability: vi.fn() }));

function query(data: unknown, overrides: Record<string, unknown> = {}) {
	return {
		data,
		isPending: false,
		isError: false,
		isFetching: false,
		dataUpdatedAt: 5000,
		refetch: vi.fn(),
		...overrides,
	};
}

const SERVER = { id: "s1", name: "alpha", status: "online" } as ServerRecord;
const ALERT = {
	id: "a1",
	name: "High CPU",
	enabled: true,
	state: "firing",
	target_type: "server",
	target_id: "s1",
	last_triggered: new Date(Date.now() - 60_000).toISOString(),
} as AlertRuleRecord;
const CHECK = {
	id: "h1",
	name: "API health",
	server: "s1",
	enabled: true,
	status: "unhealthy",
	consecutive_failures: 2,
	auto_restart: false,
	last_check_at: new Date(Date.now() - 60_000).toISOString(),
} as HealthCheckRecord;
const POLICY = {
	id: "p1",
	volume: "data",
	server: "s1",
	schedule: "0 2 * * *",
	retention_days: 7,
	enabled: true,
} as BackupPolicyRecord;
const BACKUP = {
	id: "b1",
	policy: "p1",
	volume_name: "data",
	server: "s1",
	status: "failed",
	started_at: new Date(Date.now() - 3600_000).toISOString(),
	error: "timeout",
} as BackupRecordRecord;
const BLACKOUT = {
	id: "w1",
	name: "Maintenance",
	start_time: "2026-11-30 02:00:00.000Z",
	end_time: "2026-11-30 03:00:00.000Z",
	recurring: true,
	recurrence_rule: "",
	duration_minutes: 60,
	server_ids: [],
	enabled: true,
	collectionId: "blackout_windows",
	collectionName: "blackout_windows",
} as BlackoutWindowRecord;
const CHANNEL = { id: "c1", enabled: true } as NotificationChannelRecord;
const USER = { id: "u1", enabled: true } as User;

function mockLoadedSources() {
	vi.mocked(useServers).mockReturnValue(query([SERVER]) as never);
	vi.mocked(useContainerSummary).mockReturnValue(
		query({
			total: 2,
			running: 2,
			stopped: 0,
			by_server: { s1: 2 },
			server_by_container: {},
		}) as never,
	);
	vi.mocked(useAlertRules).mockReturnValue(query([ALERT]) as never);
	vi.mocked(useHealthChecks).mockReturnValue(query([CHECK]) as never);
	vi.mocked(useEvents).mockReturnValue(query([]) as never);
	vi.mocked(useBackupRecords).mockReturnValue(query([BACKUP]) as never);
	vi.mocked(useBackupPolicies).mockReturnValue(query([POLICY]) as never);
	vi.mocked(useBlackoutWindows).mockReturnValue(query([BLACKOUT]) as never);
	vi.mocked(useNotificationChannels).mockReturnValue(query([CHANNEL]) as never);
	vi.mocked(useUsers).mockReturnValue(query([USER, { id: "u2", enabled: true } as User]) as never);
}

describe("useOverview", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(useHasCapability).mockReturnValue(true);
		mockLoadedSources();
	});

	it("derives the overview from loaded sources", () => {
		const { result } = renderHook(() => useOverview("24h"));

		expect(result.current.counts.servers.total).toBe(1);
		expect(result.current.counts.containers.running).toBe(2);
		expect(result.current.counts.alerts.firing).toBe(1);
		expect(result.current.attention).toHaveLength(3);
		expect(result.current.upNext).toHaveLength(2);
		expect(result.current.invalidSchedules).toBe(0);
		expect(result.current.setupReady).toBe(true);
		expect(result.current.setup.every((step) => step.status === "done")).toBe(true);
	});

	it("reports a partial attention failure with the source message", () => {
		vi.mocked(useAlertRules).mockReturnValue(
			query(undefined, { isError: true, isPending: false }) as never,
		);

		const { result } = renderHook(() => useOverview("24h"));

		expect(result.current.sources.alerts.error).toBe(true);
		expect(result.current.failures.attention).toEqual([
			{
				source: "alerts",
				message: "Alert rules couldn't be checked, so firing alerts may be missing",
			},
		]);
		expect(result.current.counts.alerts.firing).toBe(0);
	});

	it("hides the setup checklist when a core source fails", () => {
		vi.mocked(useBackupPolicies).mockReturnValue(
			query(undefined, { isError: true, isPending: false }) as never,
		);

		const { result } = renderHook(() => useOverview("24h"));

		expect(result.current.setupReady).toBe(false);
		expect(result.current.failures.upNext.map((failure) => failure.source)).toEqual([
			"policies",
		]);
	});

	it("marks stale only when a failed refetch kept data", () => {
		vi.mocked(useServers).mockReturnValue(
			query([SERVER], { isError: true, dataUpdatedAt: 1000 }) as never,
		);

		const { result } = renderHook(() => useOverview("24h"));

		expect(result.current.sources.servers.error).toBe(false);
		expect(result.current.staleAt).toBe(1000);
	});

	it("passes an RFC3339 from and the limit to useEvents", () => {
		renderHook(() => useOverview("6h"));

		expect(useEvents).toHaveBeenCalledWith({
			from: expect.stringMatching(/Z$/),
			limit: 4,
		});
	});

	it("passes the refresh intervals", () => {
		renderHook(() => useOverview("24h"));

		expect(useServers).toHaveBeenCalledWith(true, 15_000);
		expect(useContainerSummary).toHaveBeenCalledWith(true, 15_000);
		expect(useAlertRules).toHaveBeenCalledWith(undefined, true, 30_000);
		expect(useHealthChecks).toHaveBeenCalledWith(undefined, 30_000);
		expect(useBackupRecords).toHaveBeenCalledWith(undefined, undefined, 15_000);
		expect(useBackupPolicies).toHaveBeenCalledWith(undefined, true, 30_000);
		expect(useBlackoutWindows).toHaveBeenCalledWith(true, 60_000);
		expect(useNotificationChannels).toHaveBeenCalledWith(true, 60_000);
		expect(useUsers).toHaveBeenCalledWith(true, 60_000);
	});

	it("marks channels and users unknown without capability", () => {
		vi.mocked(useHasCapability).mockImplementation(
			(capability: string) => capability !== "notifications.view" && capability !== "users.view",
		);

		const { result } = renderHook(() => useOverview("24h"));

		expect(useNotificationChannels).toHaveBeenCalledWith(false, 60_000);
		expect(useUsers).toHaveBeenCalledWith(false, 60_000);
		expect(result.current.setup.find((step) => step.id === "channel")?.status).toBe("unknown");
		expect(result.current.setup.find((step) => step.id === "team")?.status).toBe("unknown");
	});
});
