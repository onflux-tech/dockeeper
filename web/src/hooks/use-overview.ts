import { useMemo } from "react";
import { useAlertRules } from "@/hooks/use-alerts";
import { useBackupPolicies, useBackupRecords } from "@/hooks/use-backups";
import { useContainerSummary, type ContainerSummary } from "@/hooks/use-containers";
import { useEvents, type EventRecord } from "@/hooks/use-events";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useNotificationChannels } from "@/hooks/use-notifications";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServers } from "@/hooks/use-servers";
import { useBlackoutWindows } from "@/hooks/use-settings";
import { useUsers, type User } from "@/hooks/use-users";
import {
	FAILURE_MESSAGES,
	buildAttentionItems,
	buildOverviewCounts,
	buildSetupSteps,
	buildUpNextItems,
	rangeSince,
	type AttentionItem,
	type OverviewCounts,
	type OverviewRange,
	type OverviewSourceState,
	type SetupStep,
	type SourceFailure,
	type UpNextItem,
} from "@/lib/overview";
import type {
	AlertRuleRecord,
	BackupPolicyRecord,
	BackupRecordRecord,
	BlackoutWindowRecord,
	HealthCheckRecord,
	NotificationChannelRecord,
	ServerRecord,
} from "@/types/pocketbase";

export type OverviewSourceKey =
	| "servers"
	| "containers"
	| "alerts"
	| "health"
	| "events"
	| "backups"
	| "policies"
	| "blackouts";

export type { OverviewSourceState };

export interface OverviewData {
	range: OverviewRange;
	servers: ServerRecord[];
	containerSummary: ContainerSummary | undefined;
	alerts: AlertRuleRecord[];
	healthChecks: HealthCheckRecord[];
	events: EventRecord[];
	backups: BackupRecordRecord[];
	policies: BackupPolicyRecord[];
	blackouts: BlackoutWindowRecord[];
	channels: NotificationChannelRecord[];
	users: User[];
	counts: OverviewCounts;
	attention: AttentionItem[];
	upNext: UpNextItem[];
	invalidSchedules: number;
	setup: SetupStep[];
	setupReady: boolean;
	failures: { attention: SourceFailure[]; upNext: SourceFailure[] };
	sources: Record<OverviewSourceKey, OverviewSourceState>;
	refetch: Record<OverviewSourceKey, () => void>;
	staleAt: number | null;
	isFetching: boolean;
	refetchAll: () => void;
	refetchAttention: () => void;
	refetchUpNext: () => void;
}

const EMPTY: never[] = [];

export function useOverview(range: OverviewRange): OverviewData {
	const since = useMemo(() => rangeSince(range), [range]);

	const canNotifications = useHasCapability("notifications.view");
	const canUsers = useHasCapability("users.view");

	const serversQuery = useServers(true, 15_000);
	const containersQuery = useContainerSummary(true, 15_000);
	const alertsQuery = useAlertRules(undefined, true, 30_000);
	const healthQuery = useHealthChecks(undefined, 30_000);
	const eventsQuery = useEvents({ from: since.toISOString(), limit: 4 });
	const backupsQuery = useBackupRecords(undefined, undefined, 15_000);
	const policiesQuery = useBackupPolicies(undefined, true, 30_000);
	const blackoutsQuery = useBlackoutWindows(true, 60_000);
	const channelsQuery = useNotificationChannels(canNotifications, 60_000);
	const usersQuery = useUsers(canUsers, 60_000);

	const servers = serversQuery.data ?? EMPTY;
	const alerts = alertsQuery.data ?? EMPTY;
	const healthChecks = healthQuery.data ?? EMPTY;
	const events = eventsQuery.data ?? EMPTY;
	const backups = backupsQuery.data ?? EMPTY;
	const policies = policiesQuery.data ?? EMPTY;
	const blackouts = blackoutsQuery.data ?? EMPTY;
	const channels = channelsQuery.data ?? EMPTY;
	const users = usersQuery.data ?? EMPTY;

	const serverByContainer = useMemo(
		() => containersQuery.data?.server_by_container ?? {},
		[containersQuery.data],
	);

	const upNextResult = useMemo(
		() =>
			buildUpNextItems({
				policies,
				blackouts,
				backups,
				servers,
				now: new Date(),
			}),
		[blackouts, backups, policies, servers],
	);

	const attention = useMemo(
		() =>
			buildAttentionItems({
				alerts,
				healthChecks,
				backups,
				servers,
				serverByContainer,
				since,
				now: new Date(),
			}),
		[alerts, backups, healthChecks, serverByContainer, servers, since],
	);

	const counts = useMemo(
		() =>
			buildOverviewCounts({
				servers,
				containers: containersQuery.data ?? {
					total: 0,
					running: 0,
					stopped: 0,
					by_server: {},
					server_by_container: {},
				},
				alerts,
				backups,
				serverByContainer,
				since,
				nextBackup: upNextResult.items.find((item) => item.kind === "backup") ?? null,
			}),
		[alerts, backups, containersQuery.data, serverByContainer, servers, since, upNextResult.items],
	);

	const setup = useMemo(
		() =>
			buildSetupSteps({
				servers,
				channels: channelsQuery.data,
				users: usersQuery.data,
				alerts,
				policies,
				channelsAvailable: canNotifications,
				usersAvailable: canUsers,
			}),
		[alerts, canNotifications, canUsers, channelsQuery.data, policies, servers, usersQuery.data],
	);

	const setupReady =
		serversQuery.data !== undefined &&
		alertsQuery.data !== undefined &&
		policiesQuery.data !== undefined &&
		!serversQuery.isError &&
		!alertsQuery.isError &&
		!policiesQuery.isError;

	const failures: OverviewData["failures"] = { attention: [], upNext: [] };
	if (alertsQuery.isError && alertsQuery.data === undefined) {
		failures.attention.push({ source: "alerts", message: FAILURE_MESSAGES.alerts });
	}
	if (healthQuery.isError && healthQuery.data === undefined) {
		failures.attention.push({ source: "health", message: FAILURE_MESSAGES.health });
	}
	if (backupsQuery.isError && backupsQuery.data === undefined) {
		failures.attention.push({ source: "backups", message: FAILURE_MESSAGES.backups });
	}
	if (policiesQuery.isError && policiesQuery.data === undefined) {
		failures.upNext.push({ source: "policies", message: FAILURE_MESSAGES.policies });
	}
	if (blackoutsQuery.isError && blackoutsQuery.data === undefined) {
		failures.upNext.push({ source: "blackouts", message: FAILURE_MESSAGES.blackouts });
	}

	const sources: OverviewData["sources"] = {
		servers: {
			pending: serversQuery.isPending,
			error: serversQuery.isError && serversQuery.data === undefined,
		},
		containers: {
			pending: containersQuery.isPending,
			error: containersQuery.isError && containersQuery.data === undefined,
		},
		alerts: {
			pending: alertsQuery.isPending,
			error: alertsQuery.isError && alertsQuery.data === undefined,
		},
		health: {
			pending: healthQuery.isPending,
			error: healthQuery.isError && healthQuery.data === undefined,
		},
		events: {
			pending: eventsQuery.isPending,
			error: eventsQuery.isError && eventsQuery.data === undefined,
		},
		backups: {
			pending: backupsQuery.isPending,
			error: backupsQuery.isError && backupsQuery.data === undefined,
		},
		policies: {
			pending: policiesQuery.isPending,
			error: policiesQuery.isError && policiesQuery.data === undefined,
		},
		blackouts: {
			pending: blackoutsQuery.isPending,
			error: blackoutsQuery.isError && blackoutsQuery.data === undefined,
		},
	};

	const refetch: OverviewData["refetch"] = {
		servers: () => void serversQuery.refetch(),
		containers: () => void containersQuery.refetch(),
		alerts: () => void alertsQuery.refetch(),
		health: () => void healthQuery.refetch(),
		events: () => void eventsQuery.refetch(),
		backups: () => void backupsQuery.refetch(),
		policies: () => void policiesQuery.refetch(),
		blackouts: () => void blackoutsQuery.refetch(),
	};

	const staleEntries = [
		serversQuery,
		containersQuery,
		alertsQuery,
		healthQuery,
		eventsQuery,
		backupsQuery,
		policiesQuery,
		blackoutsQuery,
	]
		.filter((query) => query.isError && query.data !== undefined)
		.map((query) => query.dataUpdatedAt);

	const isFetching = [
		serversQuery,
		containersQuery,
		alertsQuery,
		healthQuery,
		eventsQuery,
		backupsQuery,
		policiesQuery,
		blackoutsQuery,
	].some((query) => query.isFetching);

	return {
		range,
		servers,
		containerSummary: containersQuery.data,
		alerts,
		healthChecks,
		events,
		backups,
		policies,
		blackouts,
		channels,
		users,
		counts,
		attention,
		upNext: upNextResult.items,
		invalidSchedules: upNextResult.invalidSchedules,
		setup,
		setupReady,
		failures,
		sources,
		refetch,
		staleAt: staleEntries.length > 0 ? Math.min(...staleEntries) : null,
		isFetching,
		refetchAll: () => {
			for (const key of Object.keys(refetch) as OverviewSourceKey[]) refetch[key]();
		},
		refetchAttention: () => {
			refetch.alerts();
			refetch.health();
			refetch.backups();
		},
		refetchUpNext: () => {
			refetch.policies();
			refetch.blackouts();
		},
	};
}
