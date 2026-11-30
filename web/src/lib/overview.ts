import { describeCron } from "@/lib/format";
import type { ContainerSummary } from "@/hooks/use-containers";
import type { User } from "@/hooks/use-users";
import type {
	AlertRuleRecord,
	BackupPolicyRecord,
	BackupRecordRecord,
	BlackoutWindowRecord,
	HealthCheckRecord,
	NotificationChannelRecord,
	ServerRecord,
} from "@/types/pocketbase";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type OverviewRange = "1h" | "6h" | "24h" | "7d";

export const OVERVIEW_RANGES: {
	value: OverviewRange;
	label: string;
	short: string;
	hours: number;
}[] = [
	{ value: "1h", label: "Hour", short: "1h", hours: 1 },
	{ value: "6h", label: "6 hours", short: "6h", hours: 6 },
	{ value: "24h", label: "24 hours", short: "24h", hours: 24 },
	{ value: "7d", label: "7 days", short: "7d", hours: 24 * 7 },
];

export function rangeSince(range: OverviewRange, now = new Date()): Date {
	const hours = OVERVIEW_RANGES.find((r) => r.value === range)?.hours ?? 24;
	return new Date(now.getTime() - hours * HOUR);
}

export function rangeTriggerLabel(range: OverviewRange): string {
	const label = OVERVIEW_RANGES.find((r) => r.value === range)?.label ?? "24 hours";
	return `Last ${label.toLowerCase()}`;
}

function toDate(value: Date | string | number | undefined | null): Date | null {
	if (value === undefined || value === null || value === "") return null;
	if (value instanceof Date) return value;
	if (typeof value === "number") return new Date(value);
	const normalized = value.includes(" ") ? value.replace(" ", "T") : value;
	const date = new Date(normalized);
	return Number.isNaN(date.getTime()) ? null : date;
}

function ago(value: Date | string | undefined, now: Date): string {
	const date = toDate(value);
	if (!date) return "";
	const seconds = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 1000));
	if (seconds < 30) return "just now";
	if (seconds < 60) return `${seconds}s ago`;
	if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
	if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
	return `${Math.floor(seconds / 86_400)}d ago`;
}

const MONTH_NAMES: Record<string, number> = {
	JAN: 1,
	FEB: 2,
	MAR: 3,
	APR: 4,
	MAY: 5,
	JUN: 6,
	JUL: 7,
	AUG: 8,
	SEP: 9,
	OCT: 10,
	NOV: 11,
	DEC: 12,
};

const DAY_NAMES: Record<string, number> = {
	SUN: 0,
	MON: 1,
	TUE: 2,
	WED: 3,
	THU: 4,
	FRI: 5,
	SAT: 6,
};

interface CronField {
	values: Set<number>;
	wildcard: boolean;
}

interface CronSpec {
	minutes: CronField;
	hours: CronField;
	dom: CronField;
	months: CronField;
	dow: CronField;
}

function parseValue(raw: string, names?: Record<string, number>): number | null {
	const named = names?.[raw.toUpperCase()];
	if (named !== undefined) return named;
	if (!/^\d+$/.test(raw)) return null;
	return Number(raw);
}

function parseField(
	raw: string,
	min: number,
	max: number,
	names?: Record<string, number>,
	wrapDay = false,
): CronField | null {
	if (raw === "*" || raw === "?") {
		const values = new Set<number>();
		for (let v = min; v <= max; v++) values.add(v);
		return { values, wildcard: true };
	}

	const values = new Set<number>();
	for (const part of raw.split(",")) {
		const [rangePart, stepPart, extra] = part.split("/");
		if (extra !== undefined || rangePart === "") return null;

		let step = 1;
		if (stepPart !== undefined) {
			if (!/^\d+$/.test(stepPart)) return null;
			step = Number(stepPart);
			if (step <= 0) return null;
		}

		let start: number;
		let end: number;
		if (rangePart === "*") {
			start = min;
			end = max;
		} else if (rangePart.includes("-")) {
			const [from, to] = rangePart.split("-");
			const parsedFrom = parseValue(from, names);
			const parsedTo = parseValue(to, names);
			if (parsedFrom === null || parsedTo === null || parsedFrom > parsedTo) return null;
			start = parsedFrom;
			end = parsedTo;
		} else {
			const parsed = parseValue(rangePart, names);
			if (parsed === null) return null;
			start = parsed;
			end = stepPart !== undefined ? (wrapDay ? max - 1 : max) : parsed;
		}

		for (let value = start; value <= end; value += step) {
			if (value < min || value > max) return null;
			values.add(wrapDay && value === 7 ? 0 : value);
		}
	}

	if (values.size === 0) return null;
	return { values, wildcard: false };
}

function parseCron(expression: string): CronSpec | null {
	const parts = expression.trim().split(/\s+/);
	if (parts.length !== 5) return null;

	const minutes = parseField(parts[0], 0, 59);
	const hours = parseField(parts[1], 0, 23);
	const dom = parseField(parts[2], 1, 31);
	const months = parseField(parts[3], 1, 12, MONTH_NAMES);
	const dow = parseField(parts[4], 0, 7, DAY_NAMES, true);
	if (!minutes || !hours || !dom || !months || !dow) return null;

	return { minutes, hours, dom, months, dow };
}

function cronMatches(spec: CronSpec, date: Date): boolean {
	if (!spec.minutes.values.has(date.getUTCMinutes())) return false;
	if (!spec.hours.values.has(date.getUTCHours())) return false;
	if (!spec.months.values.has(date.getUTCMonth() + 1)) return false;

	const domOk = spec.dom.wildcard || spec.dom.values.has(date.getUTCDate());
	const dowOk = spec.dow.wildcard || spec.dow.values.has(date.getUTCDay());

	if (spec.dom.wildcard && spec.dow.wildcard) return true;
	if (spec.dom.wildcard) return dowOk;
	if (spec.dow.wildcard) return domOk;
	return domOk || dowOk;
}

function nextFromSpec(spec: CronSpec, from: Date, horizonDays: number): Date | null {
	const start = Math.floor(from.getTime() / MINUTE) * MINUTE + MINUTE;
	const limit = from.getTime() + horizonDays * DAY;

	for (let time = start; time <= limit; time += MINUTE) {
		const date = new Date(time);
		if (cronMatches(spec, date)) return date;
	}
	return null;
}

export function nextCronOccurrence(expression: string, from: Date, horizonDays = 7): Date | null {
	const spec = parseCron(expression);
	if (!spec) return null;
	return nextFromSpec(spec, from, horizonDays);
}

function nextWeeklyOccurrence(start: Date, now: Date): Date {
	const candidate = new Date(
		Date.UTC(
			now.getUTCFullYear(),
			now.getUTCMonth(),
			now.getUTCDate(),
			start.getUTCHours(),
			start.getUTCMinutes(),
			0,
			0,
		),
	);
	while (candidate.getUTCDay() !== start.getUTCDay() || candidate.getTime() <= now.getTime()) {
		candidate.setUTCDate(candidate.getUTCDate() + 1);
	}
	return candidate;
}

export function formatClock(value: Date | string | number): string {
	const date = toDate(value);
	if (!date) return "";
	const hours = String(date.getHours()).padStart(2, "0");
	const minutes = String(date.getMinutes()).padStart(2, "0");
	return `${hours}:${minutes}`;
}

export function formatEta(target: Date | string, now = new Date()): string {
	const date = toDate(target);
	if (!date) return "";
	const minutes = Math.max(0, Math.floor((date.getTime() - now.getTime()) / MINUTE));
	if (minutes === 0) return "now";
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const rest = minutes % 60;
	if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
	if (hours > 0) return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`;
	return `${rest}m`;
}

export function formatSince(value: Date | string, now = new Date()): string {
	const date = toDate(value);
	if (!date) return "";
	const sameDay =
		date.getFullYear() === now.getFullYear() &&
		date.getMonth() === now.getMonth() &&
		date.getDate() === now.getDate();
	if (sameDay) return `since ${formatClock(date)}`;
	const day = String(date.getDate()).padStart(2, "0");
	const month = String(date.getMonth() + 1).padStart(2, "0");
	return `since ${day}/${month}`;
}

export function scheduleLabel(expression: string): string {
	return describeCron(expression);
}

export interface OverviewSourceState {
	pending: boolean;
	error: boolean;
}

export type AttentionKind = "backup" | "health" | "alert";
export type AttentionHrefKind = "backups" | "health" | "server" | "alerts";

export interface AttentionItem {
	id: string;
	kind: AttentionKind;
	title: string;
	meta: string;
	timestamp: string;
	href: string;
	hrefKind: AttentionHrefKind;
	policyId?: string;
	serverId?: string;
}

function serverName(servers: ServerRecord[], id: string): string {
	return servers.find((s) => s.id === id)?.name ?? id;
}

function resolveAlertServer(
	rule: AlertRuleRecord,
	serverByContainer: Record<string, string>,
): string | null {
	if (rule.target_type === "server") return rule.target_id || null;
	if (rule.target_type === "container") return serverByContainer[rule.target_id] ?? null;
	return null;
}

function isFiringInRange(rule: AlertRuleRecord, since: Date): boolean {
	if (!rule.enabled || rule.state !== "firing") return false;
	if (!rule.last_triggered) return true;
	const triggered = toDate(rule.last_triggered);
	return triggered === null || triggered.getTime() >= since.getTime();
}

export function buildAttentionItems({
	alerts,
	healthChecks,
	backups,
	servers,
	serverByContainer,
	since,
	now,
}: {
	alerts: AlertRuleRecord[];
	healthChecks: HealthCheckRecord[];
	backups: BackupRecordRecord[];
	servers: ServerRecord[];
	serverByContainer: Record<string, string>;
	since: Date;
	now: Date;
}): AttentionItem[] {
	const items: AttentionItem[] = [];

	for (const rule of alerts) {
		if (!isFiringInRange(rule, since)) continue;
		const resolved = resolveAlertServer(rule, serverByContainer);
		const resolvedName = resolved ? serverName(servers, resolved) : "";
		const withTarget =
			resolvedName && !rule.name.toLowerCase().includes(resolvedName.toLowerCase());
		const relative = ago(rule.last_triggered, now);
		items.push({
			id: `alert-${rule.id}`,
			kind: "alert",
			title: withTarget ? `${rule.name} on ${resolvedName}` : rule.name,
			meta: relative ? `Alert rule firing · ${relative}` : "Alert rule firing",
			timestamp: rule.last_triggered || rule.updated,
			href: resolved ? `/servers/${resolved}` : "/alerts",
			hrefKind: resolved ? "server" : "alerts",
			serverId: resolved ?? undefined,
		});
	}

	for (const check of healthChecks) {
		if (!check.enabled || check.status !== "unhealthy") continue;
		const failed = Math.max(1, check.consecutive_failures);
		items.push({
			id: `health-${check.id}`,
			kind: "health",
			title: `Health check failing · ${check.name}`,
			meta: `${serverName(servers, check.server)} · ${failed} failed checks · auto-restart is ${
				check.auto_restart ? "on" : "off"
			}`,
			timestamp: check.last_check_at,
			href: `/health-checks?server=${check.server}`,
			hrefKind: "health",
			serverId: check.server,
		});
	}

	for (const record of backups) {
		if (record.status !== "failed") continue;
		const started = toDate(record.started_at);
		if (!started || started.getTime() < since.getTime()) continue;
		const target = record.volume_name || record.app_name || record.target_label || "backup";
		items.push({
			id: `backup-${record.id}`,
			kind: "backup",
			title: `Backup failed · ${target}`,
			meta: `${serverName(servers, record.server)} · ${record.error || "backup failed"} · ${ago(
				record.started_at,
				now,
			)}`,
			timestamp: record.started_at,
			href: `/backups?server=${record.server}`,
			hrefKind: "backups",
			policyId: record.policy,
			serverId: record.server,
		});
	}

	return items.sort((a, b) => {
		const aTime = toDate(a.timestamp)?.getTime() ?? 0;
		const bTime = toDate(b.timestamp)?.getTime() ?? 0;
		return bTime - aTime;
	});
}

export type UpNextKind = "backup" | "blackout";

export interface UpNextItem {
	id: string;
	kind: UpNextKind;
	title: string;
	meta: string;
	at: Date;
	clock: string;
	eta: string;
	endAt?: Date;
	endClock?: string;
	failed?: boolean;
	policyId?: string;
	serverId?: string;
}

export function buildUpNextItems({
	policies,
	blackouts,
	backups,
	servers,
	now,
}: {
	policies: BackupPolicyRecord[];
	blackouts: BlackoutWindowRecord[];
	backups: BackupRecordRecord[];
	servers: ServerRecord[];
	now: Date;
}): { items: UpNextItem[]; invalidSchedules: number } {
	const items: UpNextItem[] = [];
	const horizon = now.getTime() + 7 * DAY;
	let invalidSchedules = 0;

	for (const policy of policies) {
		if (!policy.enabled) continue;

		const spec = parseCron(policy.schedule);
		if (!spec) {
			invalidSchedules++;
			continue;
		}

		const at = nextFromSpec(spec, now, 7);
		if (!at || at.getTime() > horizon) continue;

		const lastRun = backups
			.filter((record) => record.policy === policy.id)
			.sort(
				(a, b) => (toDate(b.started_at)?.getTime() ?? 0) - (toDate(a.started_at)?.getTime() ?? 0),
			)[0];
		const failed = lastRun?.status === "failed";

		const target = policy.volume || policy.app_name || "App";
		items.push({
			id: `policy-${policy.id}`,
			kind: "backup",
			title: `${target} backup`,
			meta: failed
				? `${serverName(servers, policy.server)} · last run failed`
				: `${serverName(servers, policy.server)} · ${scheduleLabel(policy.schedule)} · keeps ${
						policy.retention_days
					} days`,
			at,
			clock: formatClock(at),
			eta: formatEta(at, now),
			failed,
			policyId: policy.id,
			serverId: policy.server,
		});
	}

	for (const blackout of blackouts) {
		if (!blackout.enabled) continue;

		const start = toDate(blackout.start_time);
		if (!start) continue;

		const at = blackout.recurring ? nextWeeklyOccurrence(start, now) : start;
		if (at.getTime() <= now.getTime() || at.getTime() > horizon) continue;

		const targets = blackout.server_ids.length
			? `${blackout.server_ids.length} ${
					blackout.server_ids.length === 1 ? "server" : "servers"
				} · alerts muted`
			: "All servers · alerts muted";

		const endAt = new Date(at.getTime() + (blackout.duration_minutes || 60) * MINUTE);

		items.push({
			id: `blackout-${blackout.id}`,
			kind: "blackout",
			title: blackout.name || "Maintenance window",
			meta: targets,
			at,
			clock: formatClock(at),
			endAt,
			endClock: formatClock(endAt),
			eta: formatEta(at, now),
		});
	}

	items.sort((a, b) => a.at.getTime() - b.at.getTime());
	return { items, invalidSchedules };
}

export type UpNextGroupLabel = "Today" | "Tonight" | "This week";

export function groupUpNextItems(
	items: UpNextItem[],
	now = new Date(),
): { label: UpNextGroupLabel; items: UpNextItem[] }[] {
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
	const afterTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2).getTime();

	const buckets: Record<UpNextGroupLabel, UpNextItem[]> = {
		Today: [],
		Tonight: [],
		"This week": [],
	};

	for (const item of items) {
		const time = item.at.getTime();
		if (time >= today && time < tomorrow) buckets.Today.push(item);
		else if (time >= tomorrow && time < afterTomorrow && item.at.getHours() < 6)
			buckets.Tonight.push(item);
		else buckets["This week"].push(item);
	}

	const groups: { label: UpNextGroupLabel; items: UpNextItem[] }[] = [];
	for (const label of ["Today", "Tonight", "This week"] as const) {
		if (buckets[label].length > 0) groups.push({ label, items: buckets[label] });
	}
	return groups;
}

export interface OverviewCounts {
	servers: {
		total: number;
		online: number;
		notOnline: ServerRecord[];
		capped: boolean;
	};
	containers: {
		total: number;
		running: number;
		stopped: number;
		byServer: Record<string, number>;
		offline: {
			name: string;
			containers: number;
			more: number;
			lastSeen: string;
		} | null;
	};
	alerts: {
		firing: number;
		servers: number;
		unresolved: number;
		capped: boolean;
	};
	backups: {
		total: number;
		succeeded: number;
		failed: number;
		capped: boolean;
		next: UpNextItem | null;
	};
}

export function buildOverviewCounts({
	servers,
	containers,
	alerts,
	backups,
	serverByContainer,
	since,
	nextBackup,
}: {
	servers: ServerRecord[];
	containers: ContainerSummary;
	alerts: AlertRuleRecord[];
	backups: BackupRecordRecord[];
	serverByContainer: Record<string, string>;
	since: Date;
	nextBackup: UpNextItem | null;
}): OverviewCounts {
	const online = servers.filter((s) => s.status === "online");
	const firing = alerts.filter((rule) => isFiringInRange(rule, since));
	const resolvedServers = new Set<string>();
	let unresolved = 0;
	for (const rule of firing) {
		const resolved = resolveAlertServer(rule, serverByContainer);
		if (resolved) resolvedServers.add(resolved);
		else unresolved++;
	}

	const periodBackups = backups.filter((record) => {
		const started = toDate(record.started_at);
		return started !== null && started.getTime() >= since.getTime();
	});

	const offlineWithContainers = servers
		.filter((server) => server.status === "offline" && (containers.by_server[server.id] ?? 0) > 0)
		.sort((a, b) => (toDate(b.last_seen)?.getTime() ?? 0) - (toDate(a.last_seen)?.getTime() ?? 0));
	const latestOffline = offlineWithContainers[0];

	return {
		servers: {
			total: servers.length,
			online: online.length,
			notOnline: servers.filter((s) => s.status !== "online"),
			capped: servers.length >= 500,
		},
		containers: {
			total: containers.total,
			running: containers.running,
			stopped: containers.stopped,
			byServer: containers.by_server,
			offline: latestOffline
				? {
						name: latestOffline.name,
						containers: containers.by_server[latestOffline.id] ?? 0,
						more: offlineWithContainers.length - 1,
						lastSeen: latestOffline.last_seen,
					}
				: null,
		},
		alerts: {
			firing: firing.length,
			servers: resolvedServers.size,
			unresolved,
			capped: alerts.length >= 200,
		},
		backups: {
			total: periodBackups.length,
			succeeded: periodBackups.filter((record) => record.status === "success").length,
			failed: periodBackups.filter((record) => record.status === "failed").length,
			capped: backups.length >= 200,
			next: nextBackup,
		},
	};
}

export function countLabel(value: number, capped: boolean): string {
	return capped ? `${value}+` : String(value);
}

export function overviewSubtitle({
	firstRun,
	attention,
	scheduled,
	attentionFailed,
	schedulesFailed,
}: {
	firstRun: boolean;
	attention: number;
	scheduled: number;
	attentionFailed: boolean;
	schedulesFailed: boolean;
}): string {
	if (firstRun) return "Nothing to watch yet. Connect a server and this page fills in.";

	const parts: string[] = [];
	if (attention > 0) {
		parts.push(`${attention} ${attention === 1 ? "needs" : "need"} attention now`);
	} else if (attentionFailed) {
		parts.push("Some sources unavailable");
	} else {
		parts.push("All clear");
	}

	if (schedulesFailed) parts.push("schedules unavailable");
	else if (scheduled > 0) parts.push(`${scheduled} scheduled in the next 7 days`);

	return parts.join(" · ");
}

export function percentTone(value: number): "primary" | "warning" | "destructive" {
	if (value >= 80) return "destructive";
	if (value >= 50) return "warning";
	return "primary";
}

export type SetupStepId = "server" | "channel" | "team" | "alerts" | "backups";

export interface SetupStep {
	id: SetupStepId;
	title: string;
	description: string;
	summary: string;
	href: string;
	capabilities: string[];
	status: "done" | "pending" | "unknown";
}

export function buildSetupSteps({
	servers,
	channels,
	users,
	alerts,
	policies,
	channelsAvailable,
	usersAvailable,
}: {
	servers: ServerRecord[];
	channels: NotificationChannelRecord[] | undefined;
	users: User[] | undefined;
	alerts: AlertRuleRecord[];
	policies: BackupPolicyRecord[];
	channelsAvailable: boolean;
	usersAvailable: boolean;
}): SetupStep[] {
	const enabledChannels = channels?.filter((channel) => channel.enabled) ?? [];
	const enabledUsers = users?.filter((user) => user.enabled) ?? [];
	const enabledAlerts = alerts.filter((rule) => rule.enabled);
	const enabledPolicies = policies.filter((policy) => policy.enabled);

	const channelStatus: SetupStep["status"] =
		!channelsAvailable || channels === undefined
			? "unknown"
			: enabledChannels.length > 0
				? "done"
				: "pending";
	const teamStatus: SetupStep["status"] =
		!usersAvailable || users === undefined
			? "unknown"
			: enabledUsers.length > 1
				? "done"
				: "pending";

	return [
		{
			id: "server",
			title: "Connect a server",
			description: "Everything else builds on it",
			summary:
				servers.length > 0
					? `${servers.length} server${servers.length === 1 ? "" : "s"} connected`
					: "No servers yet",
			href: "/servers/create",
			capabilities: ["servers.manage"],
			status: servers.length > 0 ? "done" : "pending",
		},
		{
			id: "channel",
			title: "Add a notification channel",
			description: "Slack, Discord, Telegram, email and more",
			summary:
				enabledChannels.length > 0
					? `${enabledChannels.length} channel${enabledChannels.length === 1 ? "" : "s"} enabled`
					: "No channels enabled",
			href: "/alerts",
			capabilities: ["notifications.manage", "alerts.view"],
			status: channelStatus,
		},
		{
			id: "team",
			title: "Invite your team",
			description: "Add users and pick their groups",
			summary:
				enabledUsers.length > 0
					? `${enabledUsers.length} user${enabledUsers.length === 1 ? "" : "s"}`
					: "Only you so far",
			href: "/users",
			capabilities: ["users.manage"],
			status: teamStatus,
		},
		{
			id: "alerts",
			title: "Create alert rules",
			description: "After a server is connected",
			summary:
				enabledAlerts.length > 0
					? `${enabledAlerts.length} rule${enabledAlerts.length === 1 ? "" : "s"} enabled`
					: "No rules enabled",
			href: "/alerts",
			capabilities: ["alerts.manage"],
			status: enabledAlerts.length > 0 ? "done" : "pending",
		},
		{
			id: "backups",
			title: "Schedule backups",
			description: "Needs a server and backup storage",
			summary:
				enabledPolicies.length > 0
					? `${enabledPolicies.length} polic${enabledPolicies.length === 1 ? "y" : "ies"} enabled`
					: "No policies enabled",
			href: "/backups",
			capabilities: ["backups.manage"],
			status: enabledPolicies.length > 0 ? "done" : "pending",
		},
	];
}

export function setupProgress(steps: SetupStep[]): number {
	return steps.filter((step) => step.status === "done").length;
}

const SETUP_LABELS: Record<SetupStepId, string> = {
	server: "Servers",
	channel: "notification channels",
	team: "team",
	alerts: "alert rules",
	backups: "backups",
};

const SETUP_ORDER: SetupStepId[] = ["server", "alerts", "team", "channel", "backups"];

export function setupSummary(steps: SetupStep[]): string {
	const done = new Set(steps.filter((step) => step.status === "done").map((step) => step.id));
	const labels = SETUP_ORDER.filter((id) => done.has(id)).map((id) => SETUP_LABELS[id]);
	if (labels.length === 0) return "";
	if (labels.length === 1) return `${labels[0]} ${labels[0] === "team" ? "is" : "are"} set up`;
	return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]} are set up`;
}

export type SourceFailureSource = "alerts" | "health" | "backups" | "policies" | "blackouts";

export interface SourceFailure {
	source: SourceFailureSource;
	message: string;
}

export const FAILURE_MESSAGES: Record<SourceFailureSource, string> = {
	alerts: "Alert rules couldn't be checked, so firing alerts may be missing",
	health: "Health checks couldn't be checked, so failing checks may be missing",
	backups: "Backups couldn't be checked, so failed runs may be missing",
	policies: "Backup schedules couldn't be checked",
	blackouts: "Maintenance windows couldn't be checked",
};
