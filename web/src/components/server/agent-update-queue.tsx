import { useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
	ArrowRight,
	CircleCheck,
	CircleDashed,
	CircleX,
	Download,
	Info,
	LoaderCircle,
	RotateCcw,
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { setServerAgentUpdateState } from "@/hooks/use-agent-update-tracker";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { useServers } from "@/hooks/use-servers";
import {
	createAgentMuteWindow,
	isDevAgentVersion,
	streamAgentUpdate,
	useAgentVersions,
	useLatestRelease,
	type AgentVersionPlan,
} from "@/hooks/use-settings";
import { getAccessToken } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ServerRecord } from "@/types/pocketbase";
import { AgentUpdateDialog } from "./agent-update-dialogs";

const RECONNECT_TIMEOUT_MS = 2 * 60 * 1000;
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

function stripVersion(version: string | undefined): string {
	return (version ?? "").trim().replace(/^v/i, "");
}

function versionMatches(current: string | undefined, target: string): boolean {
	const cleanTarget = stripVersion(target);
	if (!cleanTarget) return true;
	return stripVersion(current) === cleanTarget;
}

const rowDotColor: Record<ServerRecord["status"], string> = {
	online: "bg-primary",
	offline: "bg-subtle",
	error: "bg-destructive",
	pending: "bg-warning",
};

async function fetchServers(): Promise<ServerRecord[]> {
	const token = getAccessToken();
	const res = await fetch("/api/dk/servers", { headers: token ? { Authorization: token } : {} });
	if (!res.ok) throw new Error(res.statusText);
	return (await res.json()) as ServerRecord[];
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForBackOnline(
	serverID: string,
	toVersion: string,
	initialVersion: string,
	timeoutMs: number,
): Promise<{ back: boolean; elapsed: number }> {
	const started = Date.now();
	const deadline = started + timeoutMs;
	let sawOffline = false;
	const cleanInit = stripVersion(initialVersion);
	const cleanTo = stripVersion(toVersion);
	while (Date.now() < deadline) {
		try {
			const servers = await fetchServers();
			const server = servers.find((item) => item.id === serverID);
			const status = server?.status ?? "offline";
			if (status === "offline") sawOffline = true;
			const versionReady = versionMatches(server?.agent_version, cleanTo);
			const fastReconnected =
				status === "online" && cleanTo !== "" && cleanInit !== cleanTo && versionReady;
			if ((sawOffline && status === "online" && versionReady) || fastReconnected) {
				return { back: true, elapsed: Date.now() - started };
			}
		} catch {
			await delay(STATUS_POLL_MS);
			continue;
		}
		await delay(STATUS_POLL_MS);
	}
	try {
		const servers = await fetchServers();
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

	if (open !== prevOpen) {
		setPrevOpen(open);
		if (open) {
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
	const targetVersion = plans.find((plan) => selected.includes(plan.serverID))?.toVersion ?? "";
	const doneCount = entries.filter((entry) => entry.state === "done").length;
	const failed = entries.filter((entry) => entry.state === "failed");

	function toggle(serverID: string, value: boolean) {
		setToggles((current) => ({ ...current, [serverID]: value }));
	}

	function patchEntry(serverID: string, patch: Partial<QueueEntry>) {
		setEntries((current) =>
			current.map((entry) => (entry.serverID === serverID ? { ...entry, ...patch } : entry)),
		);
	}

	async function updateServer(plan: AgentVersionPlan): Promise<"sent" | "up-to-date" | "failed"> {
		setServerAgentUpdateState(plan.serverID, {
			phase: "updating",
			fromVersion: plan.fromVersion,
			toVersion: plan.toVersion,
		});
		if (canMuteAlerts && muteAlerts) {
			try {
				await createAgentMuteWindow(plan.serverID, plan.name);
			} catch (err) {
				toast.error(`Could not mute the alerts: ${(err as Error).message}`);
			}
		}

		patchEntry(plan.serverID, { state: "running", meta: "sending" });
		let failure = "";
		let upToDate = false;
		try {
			await streamAgentUpdate(plan.serverID, (state) => {
				if (state.step === "error") failure = state.error;
				if (state.upToDate) upToDate = true;
			});
		} catch (err) {
			failure = (err as Error).message;
		}
		if (failure) {
			setServerAgentUpdateState(plan.serverID, null);
			patchEntry(plan.serverID, { state: "failed", meta: failure, error: failure });
			return "failed";
		}
		if (upToDate) {
			setServerAgentUpdateState(plan.serverID, null);
			patchEntry(plan.serverID, { state: "done", meta: `${plan.toVersion} · up to date` });
			return "up-to-date";
		}
		return "sent";
	}

	async function waitForServer(plan: AgentVersionPlan) {
		setServerAgentUpdateState(plan.serverID, {
			phase: "restarting",
			fromVersion: plan.fromVersion,
			toVersion: plan.toVersion,
		});
		patchEntry(plan.serverID, { state: "restarting", meta: "restarting" });
		try {
			const result = await waitForBackOnline(
				plan.serverID,
				plan.toVersion,
				plan.fromVersion,
				RECONNECT_TIMEOUT_MS,
			);
			if (!result.back) {
				patchEntry(plan.serverID, {
					state: "failed",
					meta: "no reconnect",
					error: "no reconnect",
				});
				return false;
			}
			patchEntry(plan.serverID, {
				state: "done",
				meta: `${plan.toVersion} · ${Math.round(result.elapsed / 1000)} s`,
			});
			return true;
		} finally {
			setServerAgentUpdateState(plan.serverID, null);
		}
	}

	function invalidateFleet() {
		void qc.invalidateQueries({ queryKey: ["servers"] });
		void qc.invalidateQueries({ queryKey: ["agent-versions"] });
		void qc.invalidateQueries({ queryKey: ["agent-update-plan"] });
	}

	async function handleStart() {
		const targets = plans.filter((plan) => selected.includes(plan.serverID));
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
				if (stopRef.current) break;
				const status = await updateServer(plan);
				if (status === "failed" || status === "up-to-date") continue;
				const back = await waitForServer(plan);
				if (!back && stopIfNotBack) break;
			}
		} finally {
			for (const plan of targets) {
				setServerAgentUpdateState(plan.serverID, null);
			}
			invalidateFleet();
			setFinishedAt(new Date());
			setPhase("finished");
		}
	}

	async function handleRetry(plan: AgentVersionPlan) {
		setPhase("running");
		try {
			const status = await updateServer(plan);
			if (status === "sent") await waitForServer(plan);
		} finally {
			setServerAgentUpdateState(plan.serverID, null);
			invalidateFleet();
			setFinishedAt(new Date());
			setPhase("finished");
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
							title={`Update ${selected.length} agents to ${targetVersion}?`}
							sub="Settings › Agent versions"
							onClose={() => onOpenChange(false)}
						/>

						<div className="flex flex-col divide-y divide-border rounded-lg border border-border">
							{plans.map((plan) => {
								const dev = isDevAgentVersion(plan.fromVersion);
								const disabled = dev || !plan.available;
								const checked = toggles[plan.serverID] ?? (plan.available && !dev);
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
											<span className="font-mono text-[11px] text-subtle">dev build</span>
										) : (
											<span className="flex items-center gap-1.5 font-mono text-[11px]">
												<span className="text-subtle">{plan.fromVersion}</span>
												<ArrowRight className="size-3 text-subtle" aria-hidden />
												<span className="text-primary">{plan.toVersion}</span>
											</span>
										)}
									</label>
								);
							})}
						</div>

						<div className="flex flex-col gap-2">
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
								Update {selected.length} agents
							</Button>
						</DialogFooter>
					</>
				) : null}

				{phase === "running" ? (
					<>
						<QueueHeader
							icon={<Download className="size-4" aria-hidden />}
							tone="bg-secondary text-foreground"
							title={`Updating ${entries.length} agents`}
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
									<CircleX className="size-4" aria-hidden />
								) : (
									<CircleCheck className="size-4" aria-hidden />
								)
							}
							tone={failed.length > 0 ? "bg-warning/15 text-warning" : "bg-primary/15 text-primary"}
							title={`${doneCount} of ${entries.length} agents updated`}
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
	useRealtime("servers");
	const { data: servers } = useServers();
	const plans = useAgentVersions(servers ?? []);
	const latestRelease = useLatestRelease();
	const canManage = useHasCapability("settings.manage");
	const [queueOpen, setQueueOpen] = useState(false);
	const [updateTarget, setUpdateTarget] = useState<ServerRecord | null>(null);

	const rows = plans.data ?? [];
	const outdated = rows.filter((plan) => plan.available && !isDevAgentVersion(plan.fromVersion));
	const devBuilds = rows.filter((plan) => isDevAgentVersion(plan.fromVersion));
	const latest = rows.filter(
		(plan) => !isDevAgentVersion(plan.fromVersion) && !plan.available && !plan.error,
	);

	const outdatedCounts = new Map<string, number>();
	for (const plan of outdated) {
		const clean = stripVersion(plan.fromVersion) || plan.fromVersion;
		outdatedCounts.set(clean, (outdatedCounts.get(clean) ?? 0) + 1);
	}
	const latestVersion = stripVersion(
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
					<span className="text-[11px] font-medium tracking-[0.08em] text-subtle uppercase">
						Fleet
					</span>
					<h2 className="text-[20px] leading-normal font-semibold">Agent versions</h2>
					<p className="text-[13px] leading-normal text-muted-foreground">
						Each agent updates through its own connection, one server at a time.
					</p>
				</div>
				{canManage && outdated.length > 0 ? (
					<Button onClick={() => setQueueOpen(true)}>
						<Download className="size-3.5" aria-hidden />
						Update {outdated.length} agents
					</Button>
				) : null}
			</div>

			<div className="flex flex-wrap items-center gap-4">
				{Array.from(outdatedCounts.entries()).map(([version, count]) => (
					<div key={version} className="flex items-center gap-1.5">
						<span className="font-mono text-[14px] leading-normal font-semibold text-warning">
							{count}
						</span>
						<span className="text-[12px] leading-normal text-subtle">on {version}</span>
					</div>
				))}
				{devBuilds.length > 0 ? (
					<div className="flex items-center gap-1.5">
						<span className="font-mono text-[14px] leading-normal font-semibold text-muted-foreground">
							{devBuilds.length}
						</span>
						<span className="text-[12px] leading-normal text-subtle">dev build</span>
					</div>
				) : null}
				{rows.length > 0 ? (
					<div className="flex items-center gap-1.5">
						<span className="font-mono text-[14px] leading-normal font-semibold text-primary">
							{latest.length}
						</span>
						<span className="text-[12px] leading-normal text-subtle">
							{latestVersion ? `on ${latestVersion}, the latest` : "on the latest"}
						</span>
					</div>
				) : null}
			</div>

			<div className="flex flex-col divide-y divide-border overflow-hidden rounded-[10px] border border-border">
				{rows.map((plan) => {
					const server = servers?.find((item) => item.id === plan.serverID);
					const isOffline = server?.status !== "online";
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
							{plan.error ? (
								<span className="font-mono text-[12px] text-destructive">{plan.error}</span>
							) : isDevAgentVersion(plan.fromVersion) ? (
								<span className="font-mono text-[12px] text-subtle">dev build</span>
							) : plan.available ? (
								<span className="flex items-center gap-3">
									<span className="flex items-center gap-1.5">
										<span className="font-mono text-[12px] font-medium text-foreground">
											{stripVersion(plan.fromVersion)}
										</span>
										<ArrowRight className="size-[11px] text-subtle" aria-hidden />
										<span className="font-mono text-[12px] text-primary">
											{stripVersion(plan.toVersion)}
										</span>
									</span>
									{canManage && server ? (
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
								</span>
							) : (
								<span className="font-mono text-[12px] text-primary">
									{stripVersion(plan.toVersion || plan.fromVersion)}
								</span>
							)}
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
