import { useRef, useState, type ReactNode } from "react";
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
import { useHasCapability } from "@/hooks/use-permissions";
import { useServers } from "@/hooks/use-servers";
import {
	createAgentMuteWindow,
	streamAgentUpdate,
	useAgentVersions,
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

function isDevBuild(version: string): boolean {
	const clean = version.replace(/^v/, "");
	return clean === "" || clean === "dev" || clean === "develop";
}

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
	timeoutMs: number,
): Promise<{ back: boolean; elapsed: number }> {
	const started = Date.now();
	const deadline = started + timeoutMs;
	let sawOffline = false;
	while (Date.now() < deadline) {
		const servers = await fetchServers();
		const server = servers.find((item) => item.id === serverID);
		const status = server?.status ?? "offline";
		if (status === "offline") sawOffline = true;
		if (sawOffline && status === "online") {
			return { back: true, elapsed: Date.now() - started };
		}
		await delay(STATUS_POLL_MS);
	}
	const servers = await fetchServers();
	const server = servers.find((item) => item.id === serverID);
	return { back: server?.status === "online", elapsed: Date.now() - started };
}

interface AgentUpdateQueueDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	plans: AgentVersionPlan[];
}

export function AgentUpdateQueueDialog({ open, onOpenChange, plans }: AgentUpdateQueueDialogProps) {
	const [phase, setPhase] = useState<"confirm" | "running" | "finished">("confirm");
	const [toggles, setToggles] = useState<Record<string, boolean>>({});
	const [entries, setEntries] = useState<QueueEntry[]>([]);
	const [stopIfNotBack, setStopIfNotBack] = useState(true);
	const [muteAlerts, setMuteAlerts] = useState(true);
	const [finishedAt, setFinishedAt] = useState<Date | null>(null);
	const stopRef = useRef(false);

	const selected = plans
		.filter((plan) => toggles[plan.serverID] ?? (plan.available && !isDevBuild(plan.fromVersion)))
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

	async function updateServer(plan: AgentVersionPlan) {
		if (muteAlerts) {
			try {
				await createAgentMuteWindow(plan.serverID, plan.name);
			} catch (err) {
				toast.error(`Could not mute the alerts: ${(err as Error).message}`);
			}
		}

		patchEntry(plan.serverID, { state: "running", meta: "sending" });
		let failure = "";
		try {
			await streamAgentUpdate(plan.serverID, (state) => {
				if (state.step === "error") failure = state.error;
			});
		} catch (err) {
			failure = (err as Error).message;
		}
		if (failure) {
			patchEntry(plan.serverID, { state: "failed", meta: failure, error: failure });
			return false;
		}
		return true;
	}

	async function waitForServer(plan: AgentVersionPlan) {
		patchEntry(plan.serverID, { state: "restarting", meta: "restarting" });
		const result = await waitForBackOnline(plan.serverID, RECONNECT_TIMEOUT_MS);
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

		for (const plan of targets) {
			if (stopRef.current) break;
			const sent = await updateServer(plan);
			if (!sent) continue;
			const back = await waitForServer(plan);
			if (!back && stopIfNotBack) break;
		}

		setFinishedAt(new Date());
		setPhase("finished");
	}

	async function handleRetry(plan: AgentVersionPlan) {
		setPhase("running");
		const sent = await updateServer(plan);
		if (sent) await waitForServer(plan);
		setFinishedAt(new Date());
		setPhase("finished");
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

						<div className="flex flex-col gap-1">
							{plans.map((plan) => {
								const checked = selected.includes(plan.serverID);
								return (
									<div
										key={plan.serverID}
										className="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-secondary/50"
									>
										<Checkbox
											checked={checked}
											onCheckedChange={(value) => toggle(plan.serverID, value === true)}
											aria-label={plan.name}
										/>
										<span className="flex-1 text-[13px] leading-normal">{plan.name}</span>
										{plan.error ? (
											<span className="font-mono text-[12px] text-destructive">{plan.error}</span>
										) : (
											<span className="flex items-center gap-2">
												<span className="font-mono text-[12px] text-muted-foreground">
													{plan.fromVersion}
												</span>
												<ArrowRight className="size-3.5 text-subtle" aria-hidden />
												<span className="font-mono text-[12px] font-semibold text-primary">
													{plan.toVersion}
												</span>
											</span>
										)}
									</div>
								);
							})}
						</div>

						{plans.some((plan) => isDevBuild(plan.fromVersion)) ? (
							<p className="text-[12px] leading-[17px] text-muted-foreground">
								{plans
									.filter((plan) => isDevBuild(plan.fromVersion))
									.map((plan) => plan.name)
									.join(", ")}{" "}
								runs a dev build, which counts as older than any release. Tick it to replace it too.
							</p>
						) : null}

						<div className="flex flex-col gap-2.5">
							<p className="flex items-start gap-2.5 text-[12px] leading-[17px] text-muted-foreground">
								<Info className="mt-0.5 size-3.5 shrink-0 text-subtle" aria-hidden />
								One at a time, top to bottom: the next starts after the previous agent reconnects.
							</p>
							<label className="flex items-center gap-2.5">
								<Checkbox
									checked={stopIfNotBack}
									onCheckedChange={(value) => setStopIfNotBack(value === true)}
								/>
								<span className="text-[13px] leading-normal">
									Stop if an agent doesn't reconnect within 2 min
								</span>
							</label>
							<label className="flex items-center gap-2.5">
								<Checkbox
									checked={muteAlerts}
									onCheckedChange={(value) => setMuteAlerts(value === true)}
								/>
								<span className="text-[13px] leading-normal">
									Mute alerts on each server while it restarts
								</span>
							</label>
						</div>

						<DialogFooter className="gap-2 pt-1">
							<span className="flex flex-1 items-center gap-1.5 text-[12px] leading-normal text-subtle">
								<Info className="size-[13px]" aria-hidden />
								Keep this tab open until it ends
							</span>
							<Button variant="ghost" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button onClick={handleStart} disabled={selected.length === 0}>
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
									{failed.map((entry) => entry.name).join(", ")} went offline before its turn, so it
									still runs the old version. Retry once it's back online.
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
	return (
		<div className="flex items-center gap-2.5">
			{entry.state === "done" ? (
				<CircleCheck className="size-[15px] text-primary" aria-hidden />
			) : entry.state === "failed" ? (
				<CircleX className="size-[15px] text-destructive" aria-hidden />
			) : entry.state === "queued" ? (
				<CircleDashed className="size-[15px] text-subtle" aria-hidden />
			) : (
				<LoaderCircle className="size-[15px] text-primary" aria-hidden />
			)}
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

interface QueueHeaderProps {
	icon: ReactNode;
	tone: string;
	title: string;
	sub: string;
	onClose: () => void;
}

function QueueHeader({ icon, tone, title, sub, onClose }: QueueHeaderProps) {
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
	const { data: servers } = useServers();
	const plans = useAgentVersions(servers ?? []);
	const canManage = useHasCapability("settings.manage");
	const [queueOpen, setQueueOpen] = useState(false);
	const [updateTarget, setUpdateTarget] = useState<ServerRecord | null>(null);

	const rows = plans.data ?? [];
	const outdated = rows.filter((plan) => plan.available && !isDevBuild(plan.fromVersion));
	const devBuilds = rows.filter((plan) => isDevBuild(plan.fromVersion));
	const latest = rows.filter((plan) => !plan.available && !plan.error);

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
				{outdated.map((plan) => (
					<span
						key={plan.fromVersion}
						className="flex items-center gap-1.5 text-[12px] text-warning"
					>
						<span className="size-1.5 rounded-full bg-warning" />
						{outdated.filter((item) => item.fromVersion === plan.fromVersion).length} on{" "}
						{plan.fromVersion}
					</span>
				))}
				{devBuilds.length > 0 ? (
					<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
						<span className="size-1.5 rounded-full bg-subtle" />
						{devBuilds.length} dev build
					</span>
				) : null}
				{latest.length > 0 ? (
					<span className="flex items-center gap-1.5 text-[12px] text-primary">
						<span className="size-1.5 rounded-full bg-primary" />
						{latest.length} on {latest[0].toVersion}, the latest
					</span>
				) : null}
			</div>

			<div className="flex flex-col divide-y divide-border rounded-lg border border-border">
				{rows.map((plan) => {
					const server = servers?.find((item) => item.id === plan.serverID);
					return (
						<div key={plan.serverID} className="flex items-center gap-3 px-3 py-2.5">
							<span className="size-1.5 shrink-0 rounded-full bg-primary" />
							<span className="flex-1 text-[13px]">{plan.name}</span>
							<span className="font-mono text-[12px] text-subtle">{plan.platform}</span>
							{plan.error ? (
								<span className="font-mono text-[12px] text-destructive">{plan.error}</span>
							) : isDevBuild(plan.fromVersion) ? (
								<span className="flex items-center gap-3">
									<span className="font-mono text-[12px] text-warning">{plan.fromVersion}</span>
									<span className="font-mono text-[12px] text-subtle">dev build · skip</span>
								</span>
							) : plan.available ? (
								<span className="flex items-center gap-3">
									<span className="font-mono text-[12px] text-muted-foreground">
										{plan.fromVersion}
									</span>
									<ArrowRight className="size-3.5 text-subtle" aria-hidden />
									<span className="font-mono text-[12px] font-semibold text-primary">
										{plan.toVersion}
									</span>
									{canManage && server ? (
										<Button variant="outline" size="sm" onClick={() => setUpdateTarget(server)}>
											<Download className="size-3.5" aria-hidden />
											Update
										</Button>
									) : null}
								</span>
							) : (
								<span className="font-mono text-[12px] text-primary">{plan.toVersion}</span>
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
