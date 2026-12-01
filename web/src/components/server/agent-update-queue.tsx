import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
	AlertTriangle,
	ArrowRight,
	CircleCheck,
	CircleDashed,
	CircleX,
	Download,
	Info,
	ListOrdered,
	LoaderCircle,
	Lock,
	RotateCcw,
	Shield,
	X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { QueryState } from "@/components/ui/query-state";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { setServerAgentUpdateState } from "@/hooks/use-agent-update-tracker";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { useServers } from "@/hooks/use-servers";
import {
	createAgentMuteWindow,
	streamAgentUpdate,
	useAgentVersions,
	useLatestRelease,
	type AgentVersionPlan,
} from "@/hooks/use-settings";
import { getAccessToken } from "@/lib/api";
import { cn } from "@/lib/utils";
import { isDevAgentVersion, stripVersionPrefix } from "@/lib/version";
import type { ServerRecord } from "@/types/pocketbase";
import { AgentUpdateDialog } from "./agent-update-dialogs";

const RECONNECT_TIMEOUT_MS = 2 * 60 * 1000;
const FAST_RESTART_MIN_ELAPSED_MS = 1500;
const STATUS_POLL_MS = 2000;

type EntryState = "queued" | "running" | "restarting" | "done" | "failed";

interface QueueEntry {
	serverID: string;
	name: string;
	toVersion: string;
	state: EntryState;
	meta: string;
	error: string;
}

function agentNoun(count: number): string {
	return count === 1 ? "agent" : "agents";
}

function versionMatches(current: string | undefined, target: string): boolean {
	const cleanTarget = stripVersionPrefix(target);
	if (!cleanTarget) return true;
	return stripVersionPrefix(current) === cleanTarget;
}

function parseTimestampMs(value: string | undefined): number {
	if (!value) return 0;
	const normalized = value.includes(" ") ? value.replace(" ", "T") : value;
	const parsed = Date.parse(normalized);
	return Number.isNaN(parsed) ? 0 : parsed;
}

const rowDotColor: Record<ServerRecord["status"], string> = {
	online: "bg-primary",
	offline: "bg-subtle",
	error: "bg-destructive",
	pending: "bg-warning",
};

async function fetchServers(signal?: AbortSignal): Promise<ServerRecord[]> {
	const token = getAccessToken();
	const res = await fetch("/api/dk/servers", {
		headers: token ? { Authorization: token } : {},
		signal,
	});
	if (!res.ok) throw new Error(res.statusText);
	return (await res.json()) as ServerRecord[];
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
	if (signal?.aborted) return Promise.resolve();
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		function onAbort() {
			clearTimeout(timer);
			resolve();
		}
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

async function waitForBackOnline(
	serverID: string,
	toVersion: string,
	baselineLastSeenMs: number,
	timeoutMs: number,
	signal?: AbortSignal,
): Promise<{ back: boolean; elapsed: number; error?: string; aborted?: boolean }> {
	const started = Date.now();
	const deadline = started + timeoutMs;
	let sawOffline = false;
	const cleanTo = stripVersionPrefix(toVersion);
	const minReconnectAt = Math.max(baselineLastSeenMs, Math.floor(started / 1000) * 1000);

	while (Date.now() < deadline) {
		if (signal?.aborted) {
			return { back: false, elapsed: Date.now() - started, aborted: true };
		}
		try {
			const servers = await fetchServers(signal);
			const server = servers.find((item) => item.id === serverID);
			const status = server?.status ?? "offline";
			if (status === "offline") sawOffline = true;
			const versionReady = versionMatches(server?.agent_version, cleanTo);
			if (sawOffline && status === "online") {
				if (cleanTo !== "" && !versionReady) {
					const actual = stripVersionPrefix(server?.agent_version) || server?.agent_version || "";
					return {
						back: false,
						elapsed: Date.now() - started,
						error: `reconnected on ${actual}`,
					};
				}
				return { back: true, elapsed: Date.now() - started };
			}
			const lastSeenMs = parseTimestampMs(server?.last_seen);
			const fastReconnected =
				!sawOffline &&
				status === "online" &&
				cleanTo !== "" &&
				versionReady &&
				Date.now() - started >= FAST_RESTART_MIN_ELAPSED_MS &&
				lastSeenMs > minReconnectAt;
			if (fastReconnected) {
				return { back: true, elapsed: Date.now() - started };
			}
		} catch (err) {
			if ((err as Error).name === "AbortError" || signal?.aborted) {
				return { back: false, elapsed: Date.now() - started, aborted: true };
			}
		}
		await delay(STATUS_POLL_MS, signal);
	}
	if (signal?.aborted) {
		return { back: false, elapsed: Date.now() - started, aborted: true };
	}
	try {
		const servers = await fetchServers(signal);
		const server = servers.find((item) => item.id === serverID);
		const versionReady = versionMatches(server?.agent_version, cleanTo);
		return { back: server?.status === "online" && versionReady, elapsed: Date.now() - started };
	} catch {
		return { back: false, elapsed: Date.now() - started };
	}
}

interface AgentUpdateQueueDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	plans: AgentVersionPlan[];
}

export function AgentUpdateQueueDialog({ open, onOpenChange, plans }: AgentUpdateQueueDialogProps) {
	const qc = useQueryClient();
	const canMuteAlerts = useHasCapability("alerts.manage");
	const [phase, setPhase] = useState<"confirm" | "running" | "finished">("confirm");
	const [toggles, setToggles] = useState<Record<string, boolean>>({});
	const [entries, setEntries] = useState<QueueEntry[]>([]);
	const [stopIfNotBack, setStopIfNotBack] = useState(true);
	const [muteAlerts, setMuteAlerts] = useState(canMuteAlerts);
	const [finishedAt, setFinishedAt] = useState<Date | null>(null);
	const [prevOpen, setPrevOpen] = useState(open);
	const stopRef = useRef(false);
	const runningRef = useRef(false);
	const unmountedRef = useRef(false);
	const abortRef = useRef<AbortController | null>(null);
	const activeTargetsRef = useRef<string[]>([]);

	useEffect(() => {
		return () => {
			unmountedRef.current = true;
			stopRef.current = true;
			abortRef.current?.abort();
			abortRef.current = null;
			for (const id of activeTargetsRef.current) {
				setServerAgentUpdateState(id, null);
			}
			activeTargetsRef.current = [];
		};
	}, []);

	if (open !== prevOpen) {
		setPrevOpen(open);
		if (open && phase !== "running") {
			setPhase("confirm");
			setToggles({});
			setEntries([]);
			setStopIfNotBack(true);
			setMuteAlerts(canMuteAlerts);
			setFinishedAt(null);
			stopRef.current = false;
		}
	}

	const selected = plans
		.filter(
			(plan) => toggles[plan.serverID] ?? (plan.available && !isDevAgentVersion(plan.fromVersion)),
		)
		.map((plan) => plan.serverID);
	const rawTargetVersion = plans.find((plan) => selected.includes(plan.serverID))?.toVersion ?? "";
	const targetVersion = stripVersionPrefix(rawTargetVersion) || rawTargetVersion;
	const devPlans = plans.filter((plan) => plan.available && isDevAgentVersion(plan.fromVersion));
	const doneCount = entries.filter((entry) => entry.state === "done").length;
	const failed = entries.filter((entry) => entry.state === "failed");

	function toggle(serverID: string, value: boolean) {
		setToggles((current) => ({ ...current, [serverID]: value }));
	}

	function patchEntry(serverID: string, patch: Partial<QueueEntry>) {
		if (unmountedRef.current) return;
		setEntries((current) =>
			current.map((entry) => (entry.serverID === serverID ? { ...entry, ...patch } : entry)),
		);
	}

	async function updateServer(
		plan: AgentVersionPlan,
		signal: AbortSignal,
	): Promise<"sent" | "up-to-date" | "failed" | "aborted"> {
		setServerAgentUpdateState(plan.serverID, {
			phase: "updating",
			fromVersion: plan.fromVersion,
			toVersion: plan.toVersion,
		});
		if (canMuteAlerts && muteAlerts) {
			try {
				await createAgentMuteWindow(plan.serverID, plan.name);
			} catch (err) {
				if (!unmountedRef.current) {
					toast.error(`Could not mute the alerts: ${(err as Error).message}`);
				}
			}
		}

		patchEntry(plan.serverID, { state: "running", meta: "sending" });
		let failure = "";
		let upToDate = false;
		const displayTo = stripVersionPrefix(plan.toVersion) || plan.toVersion;
		try {
			await streamAgentUpdate(
				plan.serverID,
				(state) => {
					if (state.step === "error") failure = state.error;
					if (state.upToDate) upToDate = true;
				},
				signal,
			);
		} catch (err) {
			if ((err as Error).name === "AbortError" || signal.aborted) {
				setServerAgentUpdateState(plan.serverID, null);
				return "aborted";
			}
			failure = (err as Error).message;
		}
		if (failure) {
			setServerAgentUpdateState(plan.serverID, null);
			patchEntry(plan.serverID, { state: "failed", meta: failure, error: failure });
			return "failed";
		}
		if (upToDate) {
			setServerAgentUpdateState(plan.serverID, null);
			patchEntry(plan.serverID, { state: "done", meta: `${displayTo} · up to date` });
			return "up-to-date";
		}
		return "sent";
	}

	async function waitForServer(plan: AgentVersionPlan, signal: AbortSignal) {
		setServerAgentUpdateState(plan.serverID, {
			phase: "restarting",
			fromVersion: plan.fromVersion,
			toVersion: plan.toVersion,
		});
		const startedAt = Date.now();
		patchEntry(plan.serverID, { state: "restarting", meta: "restarting · 0 s" });
		const timer = setInterval(() => {
			if (signal.aborted || unmountedRef.current) return;
			const sec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
			patchEntry(plan.serverID, { state: "restarting", meta: `restarting · ${sec} s` });
		}, 1000);
		try {
			const baselineLastSeenMs = parseTimestampMs(plan.lastSeen);
			const result = await waitForBackOnline(
				plan.serverID,
				plan.toVersion,
				baselineLastSeenMs,
				RECONNECT_TIMEOUT_MS,
				signal,
			);
			if (result.aborted || signal.aborted) return false;
			if (!result.back) {
				const reason = result.error || "no reconnect";
				patchEntry(plan.serverID, {
					state: "failed",
					meta: reason,
					error: reason,
				});
				return false;
			}
			const displayTo = stripVersionPrefix(plan.toVersion) || plan.toVersion;
			patchEntry(plan.serverID, {
				state: "done",
				meta: `${displayTo} · back in ${Math.round(result.elapsed / 1000)} s`,
			});
			return true;
		} finally {
			clearInterval(timer);
			setServerAgentUpdateState(plan.serverID, null);
		}
	}

	function invalidateFleet() {
		void qc.invalidateQueries({ queryKey: ["servers"] });
		void qc.invalidateQueries({ queryKey: ["agent-versions"] });
		void qc.invalidateQueries({ queryKey: ["agent-update-plan"] });
	}

	async function handleStart() {
		if (runningRef.current) return;
		const targets = plans.filter((plan) => selected.includes(plan.serverID));
		const controller = new AbortController();
		abortRef.current = controller;
		runningRef.current = true;
		activeTargetsRef.current = targets.map((plan) => plan.serverID);
		stopRef.current = false;
		setPhase("running");
		setFinishedAt(null);
		setEntries(
			targets.map((plan) => ({
				serverID: plan.serverID,
				name: plan.name,
				toVersion: plan.toVersion,
				state: "queued" as EntryState,
				meta: "queued",
				error: "",
			})),
		);

		try {
			for (const plan of targets) {
				if (stopRef.current || controller.signal.aborted) break;
				const status = await updateServer(plan, controller.signal);
				if (status === "aborted") break;
				if (status === "failed" || status === "up-to-date") continue;
				const back = await waitForServer(plan, controller.signal);
				if (!back && stopIfNotBack) break;
			}
		} finally {
			runningRef.current = false;
			abortRef.current = null;
			for (const plan of targets) {
				setServerAgentUpdateState(plan.serverID, null);
			}
			activeTargetsRef.current = [];
			if (!unmountedRef.current) {
				invalidateFleet();
				setFinishedAt(new Date());
				setPhase("finished");
			}
		}
	}

	async function handleRetry(plan: AgentVersionPlan) {
		if (runningRef.current) return;
		const controller = new AbortController();
		abortRef.current = controller;
		runningRef.current = true;
		activeTargetsRef.current = [plan.serverID];
		setPhase("running");
		try {
			const status = await updateServer(plan, controller.signal);
			if (status === "sent") await waitForServer(plan, controller.signal);
		} finally {
			runningRef.current = false;
			abortRef.current = null;
			setServerAgentUpdateState(plan.serverID, null);
			activeTargetsRef.current = [];
			if (!unmountedRef.current) {
				invalidateFleet();
				setFinishedAt(new Date());
				setPhase("finished");
			}
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent showCloseButton={false} className="gap-4 p-[22px] sm:max-w-[500px]">
				{phase === "confirm" ? (
					<>
						<QueueHeader
							icon={<Download className="size-4" aria-hidden />}
							tone="bg-secondary text-foreground"
							title={`Update ${selected.length} ${agentNoun(selected.length)} to ${targetVersion}?`}
							sub="Settings › Agent versions"
							onClose={() => onOpenChange(false)}
						/>

						<div className="flex flex-col divide-y divide-border rounded-lg border border-border">
							{plans.map((plan) => {
								const dev = isDevAgentVersion(plan.fromVersion);
								const disabled = !plan.available;
								const checked = toggles[plan.serverID] ?? (plan.available && !dev);
								const displayFrom = stripVersionPrefix(plan.fromVersion) || plan.fromVersion;
								const displayTo = stripVersionPrefix(plan.toVersion) || plan.toVersion;
								return (
									<label key={plan.serverID} className="flex items-center gap-2.5 px-3 py-2">
										<Checkbox
											checked={checked}
											disabled={disabled}
											onCheckedChange={(value) => toggle(plan.serverID, value === true)}
										/>
										<span className="flex-1 text-[13px]">{plan.name}</span>
										{plan.error ? (
											<span className="font-mono text-[11px] text-destructive">{plan.error}</span>
										) : dev ? (
											<span className="flex items-center gap-1.5 font-mono text-[11px]">
												<span className="text-subtle">dev build</span>
												{displayTo ? (
													<>
														<ArrowRight className="size-3 text-subtle" aria-hidden />
														<span className="text-subtle">{displayTo}</span>
													</>
												) : null}
											</span>
										) : (
											<span className="flex items-center gap-1.5 font-mono text-[11px]">
												<span className="text-subtle">{displayFrom}</span>
												<ArrowRight className="size-3 text-subtle" aria-hidden />
												<span className="text-primary">{displayTo}</span>
											</span>
										)}
									</label>
								);
							})}
						</div>

						{devPlans.length > 0 ? (
							<p className="text-[12px] leading-[17px] text-subtle">
								{devPlans.map((plan) => plan.name).join(", ")}{" "}
								{devPlans.length === 1
									? "runs a dev build, which counts as older than any release. Tick it to replace it too."
									: "run dev builds, which count as older than any release. Tick them to replace them too."}
							</p>
						) : null}

						<div className="flex flex-col gap-2">
							<div className="flex items-start gap-2.5">
								<ListOrdered className="mt-0.5 size-[15px] shrink-0 text-subtle" aria-hidden />
								<span className="text-[13px] leading-normal text-muted-foreground">
									One at a time, top to bottom: the next starts after the previous agent reconnects.
								</span>
							</div>
							<label className="flex items-center gap-2.5">
								<Checkbox
									checked={stopIfNotBack}
									onCheckedChange={(value) => setStopIfNotBack(value === true)}
								/>
								<span className="text-[13px] leading-normal">
									Stop if an agent doesn&apos;t reconnect within 2 min
								</span>
							</label>
							{canMuteAlerts ? (
								<label className="flex items-center gap-2.5">
									<Checkbox
										checked={muteAlerts}
										onCheckedChange={(value) => setMuteAlerts(value === true)}
									/>
									<span className="text-[13px] leading-normal">
										Mute alerts on each server while it restarts
									</span>
								</label>
							) : null}
						</div>

						<DialogFooter className="gap-2 pt-1">
							<span className="flex flex-1 items-center gap-1.5 text-[12px] leading-normal text-subtle">
								<Info className="size-[13px]" aria-hidden />
								Keep this tab open until it ends
							</span>
							<Button variant="ghost" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button onClick={() => void handleStart()} disabled={selected.length === 0}>
								<Download className="size-3.5" aria-hidden />
								Update {selected.length} {agentNoun(selected.length)}
							</Button>
						</DialogFooter>
					</>
				) : null}

				{phase === "running" ? (
					<>
						<QueueHeader
							icon={<Download className="size-4" aria-hidden />}
							tone="bg-secondary text-foreground"
							title={`Updating ${entries.length} ${agentNoun(entries.length)}`}
							sub={`${doneCount} of ${entries.length} · one at a time`}
							onClose={() => onOpenChange(false)}
						/>

						<Progress value={entries.length ? (doneCount / entries.length) * 100 : 0} />

						<div className="flex flex-col gap-2.5">
							{entries.map((entry) => (
								<EntryRow key={entry.serverID} entry={entry} />
							))}
						</div>

						<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
							<p className="text-[12px] leading-[17px] text-muted-foreground">
								The queue runs in this browser tab. You can close the window; each server header
								shows its own state.
							</p>
						</div>

						<DialogFooter className="gap-2 pt-1">
							<span className="flex-1" />
							<Button
								variant="ghost"
								onClick={() => {
									stopRef.current = true;
								}}
							>
								Stop after this one
							</Button>
							<Button variant="ghost" onClick={() => onOpenChange(false)}>
								Close
							</Button>
						</DialogFooter>
					</>
				) : null}

				{phase === "finished" ? (
					<>
						<QueueHeader
							icon={
								failed.length > 0 ? (
									<AlertTriangle className="size-4" aria-hidden />
								) : (
									<CircleCheck className="size-4" aria-hidden />
								)
							}
							tone={failed.length > 0 ? "bg-warning/15 text-warning" : "bg-primary/15 text-primary"}
							title={`${doneCount} of ${entries.length} ${agentNoun(entries.length)} updated`}
							sub={`Finished at ${
								finishedAt
									? finishedAt.toLocaleTimeString([], {
											hour: "2-digit",
											minute: "2-digit",
										})
									: ""
							}`}
							onClose={() => onOpenChange(false)}
						/>

						<div className="flex flex-col gap-2.5">
							{entries.map((entry) => (
								<EntryRow key={entry.serverID} entry={entry} />
							))}
						</div>

						{failed.length > 0 ? (
							<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
								<p className="text-[12px] leading-[17px] text-muted-foreground">
									{failed.every(
										(entry) =>
											entry.error === "no reconnect" ||
											entry.error.toLowerCase().includes("offline"),
									)
										? `${failed.map((entry) => entry.name).join(", ")} didn't reconnect in time, so check the agent status and retry.`
										: `${failed.map((entry) => entry.name).join(", ")} failed to finish updating and still runs the old version. Retry once ready.`}
								</p>
							</div>
						) : null}

						<DialogFooter className="gap-2 pt-1">
							<span className="flex-1" />
							{failed.length > 0 ? (
								<Button
									variant="secondary"
									onClick={() => {
										const plan = plans.find((item) => item.serverID === failed[0].serverID);
										if (plan) void handleRetry(plan);
									}}
								>
									<RotateCcw className="size-3.5" aria-hidden />
									Retry {failed[0].name}
								</Button>
							) : null}
							<Button onClick={() => onOpenChange(false)}>Done</Button>
						</DialogFooter>
					</>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

function EntryRow({ entry }: { entry: QueueEntry }) {
	const icon =
		entry.state === "done" ? (
			<CircleCheck className="size-[15px] text-primary" aria-hidden />
		) : entry.state === "failed" ? (
			<CircleX className="size-[15px] text-destructive" aria-hidden />
		) : entry.state === "queued" ? (
			<CircleDashed className="size-[15px] text-subtle" aria-hidden />
		) : (
			<LoaderCircle className="size-[15px] animate-spin text-primary" aria-hidden />
		);

	return (
		<div className="flex items-center gap-2.5">
			{icon}
			<span className="flex-1 text-[13px] leading-normal">{entry.name}</span>
			<span
				className={cn(
					"font-mono text-[12px] leading-normal whitespace-nowrap",
					entry.state === "failed" ? "text-destructive" : "text-subtle",
				)}
			>
				{entry.meta}
			</span>
		</div>
	);
}

function QueueHeader({
	icon,
	tone,
	title,
	sub,
	onClose,
}: {
	icon: ReactNode;
	tone: string;
	title: string;
	sub: string;
	onClose: () => void;
}) {
	return (
		<div className="flex items-center gap-3">
			<div className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", tone)}>
				{icon}
			</div>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<DialogTitle className="text-[17px] leading-normal font-semibold">{title}</DialogTitle>
				<DialogDescription className="text-[12px] leading-normal text-subtle">
					{sub}
				</DialogDescription>
			</div>
			<Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close">
				<X className="size-4" />
			</Button>
		</div>
	);
}

export function AgentVersionsPanel() {
	const canViewServers = useHasCapability("servers.view");
	const canManageServers = useHasCapability("servers.manage");
	const canManage = useHasCapability("settings.manage");
	useRealtime("servers", undefined, canManageServers);
	const serversQuery = useServers(canViewServers);
	const servers = serversQuery.data;
	const plans = useAgentVersions(servers ?? [], canViewServers);
	const latestRelease = useLatestRelease();
	const [queueOpen, setQueueOpen] = useState(false);
	const [updateTarget, setUpdateTarget] = useState<ServerRecord | null>(null);

	if (!canViewServers) {
		return (
			<div className="flex min-h-[220px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="empty"
					icon={Lock}
					title="You can't view fleet agent versions"
					description="Your role is missing servers.view."
					action={
						<span className="inline-flex items-center gap-1.5 rounded-[6px] border border-border px-2 py-[3px] font-mono text-[12px] text-muted-foreground">
							<Shield className="size-3" aria-hidden />
							servers.view
						</span>
					}
				/>
			</div>
		);
	}

	if (serversQuery.isLoading || (Boolean(servers?.length) && plans.isLoading && !plans.data)) {
		return (
			<QueryState
				variant="loading"
				title="Loading agent versions"
				description="Checking connected servers and available releases."
				framed
			/>
		);
	}

	if (serversQuery.isError) {
		return (
			<QueryState
				variant="error"
				title="Couldn't load servers"
				description={serversQuery.error?.message || "The manager didn't answer."}
				onRetry={() => void serversQuery.refetch()}
				framed
			/>
		);
	}

	if (plans.isError) {
		return (
			<QueryState
				variant="error"
				title="Couldn't load agent versions"
				description={plans.error?.message || "The manager didn't answer."}
				onRetry={() => void plans.refetch()}
				framed
			/>
		);
	}

	const rows = plans.data ?? [];
	const outdated = rows.filter((plan) => plan.available && !isDevAgentVersion(plan.fromVersion));
	const devBuilds = rows.filter((plan) => isDevAgentVersion(plan.fromVersion));
	const latest = rows.filter(
		(plan) => !isDevAgentVersion(plan.fromVersion) && !plan.available && !plan.error,
	);

	const outdatedCounts = new Map<string, number>();
	for (const plan of outdated) {
		const clean = stripVersionPrefix(plan.fromVersion) || plan.fromVersion;
		outdatedCounts.set(clean, (outdatedCounts.get(clean) ?? 0) + 1);
	}
	const latestVersion = stripVersionPrefix(
		latest[0]?.toVersion ||
			outdated[0]?.toVersion ||
			latestRelease.data?.latest ||
			latestRelease.data?.current ||
			"",
	);

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="flex flex-col gap-1">
					<span className="text-[11px] leading-[normal] font-semibold tracking-[0.6px] text-subtle uppercase">
						Fleet
					</span>
					<h2 className="text-[20px] leading-normal font-semibold tracking-[-0.3px]">
						Agent versions
					</h2>
					<p className="text-[13px] leading-[19px] text-muted-foreground">
						Each agent updates through its own connection, one server at a time.
					</p>
				</div>
				{canManage && outdated.length > 0 ? (
					<Button onClick={() => setQueueOpen(true)}>
						<Download className="size-4" aria-hidden />
						Update {outdated.length} {agentNoun(outdated.length)}
					</Button>
				) : null}
			</div>

			<div className="flex flex-wrap items-center gap-4">
				{Array.from(outdatedCounts.entries()).map(([version, count]) => (
					<div key={version} className="flex items-center gap-1.5">
						<span className="font-mono text-[14px] leading-normal font-semibold text-warning">
							{count}
						</span>
						<span className="text-[12px] leading-normal text-muted-foreground">on {version}</span>
					</div>
				))}
				{devBuilds.length > 0 ? (
					<div className="flex items-center gap-1.5">
						<span className="font-mono text-[14px] leading-normal font-semibold text-muted-foreground">
							{devBuilds.length}
						</span>
						<span className="text-[12px] leading-normal text-muted-foreground">dev build</span>
					</div>
				) : null}
				{rows.length > 0 ? (
					<div className="flex items-center gap-1.5">
						<span className="font-mono text-[14px] leading-normal font-semibold text-primary">
							{latest.length}
						</span>
						<span className="text-[12px] leading-normal text-muted-foreground">
							{latestVersion ? `on ${latestVersion}, the latest` : "on the latest"}
						</span>
					</div>
				) : null}
			</div>

			<div className="flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
				{rows.map((plan) => {
					const server = servers?.find((item) => item.id === plan.serverID);
					const isOffline = server?.status !== "online";
					const isDev = isDevAgentVersion(plan.fromVersion);
					return (
						<div
							key={plan.serverID}
							className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5"
						>
							<span
								className={cn(
									"size-2 shrink-0 rounded-full",
									server ? (rowDotColor[server.status] ?? "bg-subtle") : "bg-subtle",
								)}
							/>
							<span className="min-w-[120px] flex-1 truncate text-[13px] font-semibold">
								{plan.name}
							</span>
							<span className="shrink-0 font-mono text-[12px] text-subtle sm:w-[110px]">
								{plan.platform}
							</span>
							<div className="flex shrink-0 items-center gap-1.5 sm:w-[150px]">
								{plan.error ? (
									<span className="truncate font-mono text-[12px] text-destructive">
										{plan.error}
									</span>
								) : isDev ? (
									<span className="font-mono text-[12px] font-medium text-warning">dev</span>
								) : plan.available ? (
									<>
										<span className="font-mono text-[12px] font-medium text-foreground">
											{stripVersionPrefix(plan.fromVersion)}
										</span>
										<ArrowRight className="size-[11px] text-subtle" aria-hidden />
										<span className="font-mono text-[12px] text-primary">
											{stripVersionPrefix(plan.toVersion)}
										</span>
									</>
								) : (
									<span className="font-mono text-[12px] text-primary">
										{stripVersionPrefix(plan.toVersion || plan.fromVersion)}
									</span>
								)}
							</div>
							<div className="flex shrink-0 items-center justify-end sm:w-[110px]">
								{plan.error ? null : isDev ? (
									<span className="text-[12px] text-subtle">dev build</span>
								) : plan.available && canManage && server ? (
									isOffline ? (
										<Tooltip>
											<TooltipTrigger asChild>
												<span className="inline-flex">
													<Button
														variant="secondary"
														disabled
														className="h-[30px] gap-2 border border-border px-3.5 text-[14px]"
													>
														<Download className="size-4" aria-hidden />
														Update
													</Button>
												</span>
											</TooltipTrigger>
											<TooltipContent>Server is offline</TooltipContent>
										</Tooltip>
									) : (
										<Button
											variant="secondary"
											className="h-[30px] gap-2 border border-border px-3.5 text-[14px]"
											onClick={() => setUpdateTarget(server)}
										>
											<Download className="size-4" aria-hidden />
											Update
										</Button>
									)
								) : null}
							</div>
						</div>
					);
				})}
			</div>

			<AgentUpdateQueueDialog open={queueOpen} onOpenChange={setQueueOpen} plans={rows} />

			{updateTarget ? (
				<AgentUpdateDialog
					open
					onOpenChange={(next) => {
						if (!next) setUpdateTarget(null);
					}}
					server={updateTarget}
				/>
			) : null}
		</div>
	);
}
