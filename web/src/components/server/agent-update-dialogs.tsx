import { useEffect, useRef, useState, type ReactNode } from "react";
import {
	ArrowRight,
	ArrowUpRight,
	CircleCheck,
	CircleDashed,
	CircleMinus,
	CircleX,
	Copy,
	Download,
	Info,
	LoaderCircle,
	RotateCcw,
	ShieldCheck,
	Unplug,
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
import { setServerAgentUpdateState } from "@/hooks/use-agent-update-tracker";
import { useHasCapability } from "@/hooks/use-permissions";
import {
	createAgentMuteWindow,
	useAgentUpdate,
	useAgentUpdatePlan,
	type AgentUpdatePlan,
	type AgentUpdateStep,
} from "@/hooks/use-settings";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import { stripVersionPrefix } from "@/lib/version";
import type { ServerRecord } from "@/types/pocketbase";

const RECONNECT_TIMEOUT_MS = 2 * 60 * 1000;
const FAST_RESTART_MIN_ELAPSED_MS = 1500;
const MUTE_MINUTES = 10;

type StepState = "done" | "active" | "pending" | "failed" | "skipped";

interface Step {
	label: string;
	meta: string;
	state: StepState;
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

function agentAssetName(source: string, version: string, os: string, arch: string): string {
	const clean = stripVersionPrefix(version);
	return source === "bundled"
		? `dockeeper-agent-${os}-${arch}`
		: `dockeeper-agent_${clean}_${os}_${arch}.tar.gz`;
}

function releaseNotesUrl(version: string): string {
	return `https://github.com/onflux-tech/dockeeper/releases/tag/v${stripVersionPrefix(version)}`;
}

function chunkLabel(bytes: number): string {
	if (!bytes) return "";
	return `${Math.round(bytes / 1024)} KB chunks`;
}

function formatClock(timestamp: number): string {
	if (!timestamp) return "";
	return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function secondsBetween(completedAt: number, backAtMs: number): number {
	if (!completedAt || !backAtMs) return 0;
	return Math.max(0, Math.round((backAtMs - completedAt) / 1000));
}

function StepIcon({ state }: { state: StepState }) {
	if (state === "done") return <CircleCheck className="size-[15px] text-primary" aria-hidden />;
	if (state === "active") {
		return <LoaderCircle className="size-[15px] animate-spin text-primary" aria-hidden />;
	}
	if (state === "failed") return <CircleX className="size-[15px] text-destructive" aria-hidden />;
	if (state === "skipped") return <CircleMinus className="size-[15px] text-subtle" aria-hidden />;
	return <CircleDashed className="size-[15px] text-subtle" aria-hidden />;
}

function StepList({ steps }: { steps: Step[] }) {
	return (
		<div className="flex flex-col gap-2.5">
			{steps.map((step) => (
				<div key={step.label} className="flex items-center gap-2.5">
					<StepIcon state={step.state} />
					<span
						className={cn(
							"flex-1 text-[13px] leading-normal",
							step.state === "done" ? "text-foreground" : "text-muted-foreground",
						)}
					>
						{step.label}
					</span>
					<span
						className={cn(
							"font-mono text-[12px] leading-normal whitespace-nowrap",
							step.state === "failed" ? "text-destructive" : "text-subtle",
						)}
					>
						{step.meta}
					</span>
				</div>
			))}
		</div>
	);
}

interface AgentUpdateDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	server: ServerRecord;
}

export function AgentUpdateDialog({ open, onOpenChange, server }: AgentUpdateDialogProps) {
	const canMuteAlerts = useHasCapability("alerts.manage");
	const [started, setStarted] = useState(false);
	const [mute, setMute] = useState(false);
	const [wentOffline, setWentOffline] = useState(server.status === "offline");
	const [timedOut, setTimedOut] = useState(false);
	const [timedOutAt, setTimedOutAt] = useState(0);
	const [backAtMs, setBackAtMs] = useState(0);
	const [restartStartedAt, setRestartStartedAt] = useState(0);
	const [restartNowMs, setRestartNowMs] = useState(0);
	const [restartBaselineLastSeenMs, setRestartBaselineLastSeenMs] = useState(0);
	const [resetOnNextOpen, setResetOnNextOpen] = useState(false);
	const [prevServerId, setPrevServerId] = useState(server.id);
	const [prevOpen, setPrevOpen] = useState(open);
	const [prevStatus, setPrevStatus] = useState(server.status);
	const doneToastSentRef = useRef(false);
	const upToDateHandledRef = useRef(false);
	const inFlightServerRef = useRef<string | null>(null);
	const effectServerIdRef = useRef(server.id);
	const update = useAgentUpdate();
	const abortUpdate = update.abort;
	const planQuery = useAgentUpdatePlan(server.id, open);
	const plan = planQuery.data;

	const os = server.os || "linux";
	const arch = server.arch || "amd64";
	const step = update.state.step;
	const upToDate = update.state.upToDate;
	const source = update.state.source || plan?.source || "";
	const rawFromVersion =
		update.state.fromVersion || plan?.from_version || server.agent_version || "";
	const rawToVersion = update.state.toVersion || plan?.to_version || "";
	const fromVersion = stripVersionPrefix(rawFromVersion) || rawFromVersion;
	const toVersion = stripVersionPrefix(rawToVersion) || rawToVersion;
	const runtime = plan?.agent_runtime || server.agent_runtime || "";
	const fileName = agentAssetName(source, toVersion, os, arch);

	const cleanCurrent = stripVersionPrefix(server.agent_version);
	const cleanTarget = stripVersionPrefix(toVersion);
	const lastSeenMs = parseTimestampMs(server.last_seen);
	const fastVersionMatch =
		!wentOffline &&
		server.status === "online" &&
		cleanTarget !== "" &&
		cleanCurrent === cleanTarget &&
		restartStartedAt > 0 &&
		restartNowMs - restartStartedAt >= FAST_RESTART_MIN_ELAPSED_MS &&
		lastSeenMs > Math.max(restartBaselineLastSeenMs, Math.floor(restartStartedAt / 1000) * 1000);

	const rolledBack =
		wentOffline &&
		server.status === "online" &&
		cleanTarget !== "" &&
		!versionMatches(server.agent_version, toVersion);

	const backOnline =
		(wentOffline &&
			server.status === "online" &&
			versionMatches(server.agent_version, toVersion)) ||
		fastVersionMatch;

	const timedOutOnlineValid =
		timedOut && server.status === "online" && versionMatches(server.agent_version, toVersion);

	const phase =
		!started || upToDate
			? "confirm"
			: step === "error" || rolledBack
				? "failed"
				: step === "done"
					? backOnline || timedOutOnlineValid
						? "done"
						: timedOut
							? "not-back"
							: "progress"
					: "progress";

	const isInFlight = phase === "progress";

	if (server.id !== prevServerId) {
		setPrevServerId(server.id);
		setStarted(false);
		setMute(false);
		setWentOffline(server.status === "offline");
		setTimedOut(false);
		setTimedOutAt(0);
		setBackAtMs(0);
		setRestartStartedAt(0);
		setRestartNowMs(0);
		setRestartBaselineLastSeenMs(0);
		setResetOnNextOpen(false);
	}

	if (open !== prevOpen) {
		setPrevOpen(open);
		if (!open) {
			setResetOnNextOpen(phase !== "progress");
		} else if (resetOnNextOpen && !isInFlight) {
			setResetOnNextOpen(false);
			setStarted(false);
			setMute(false);
			setWentOffline(false);
			setTimedOut(false);
			setTimedOutAt(0);
			setBackAtMs(0);
			setRestartStartedAt(0);
			setRestartNowMs(0);
			setRestartBaselineLastSeenMs(0);
			doneToastSentRef.current = false;
			upToDateHandledRef.current = false;
		}
	}

	if (server.status !== prevStatus) {
		setPrevStatus(server.status);
		if (server.status === "offline") setWentOffline(true);
	}

	useEffect(() => {
		if (server.status === "online" && backAtMs === 0 && (wentOffline || fastVersionMatch)) {
			setBackAtMs(Date.now());
		}
	}, [server.status, wentOffline, fastVersionMatch, backAtMs]);

	useEffect(() => {
		if (!started || step !== "done" || upToDate) return;
		if (restartStartedAt === 0) {
			const now = Date.now();
			setRestartStartedAt(now);
			setRestartNowMs(now);
			setRestartBaselineLastSeenMs(parseTimestampMs(server.last_seen));
		}
		if (backOnline || timedOut || rolledBack) return;
		const tick = setInterval(() => setRestartNowMs(Date.now()), 250);
		const timer = setTimeout(() => {
			setTimedOutAt(Date.now());
			setTimedOut(true);
		}, RECONNECT_TIMEOUT_MS);
		return () => {
			clearInterval(tick);
			clearTimeout(timer);
		};
	}, [
		started,
		step,
		upToDate,
		restartStartedAt,
		backOnline,
		timedOut,
		rolledBack,
		server.last_seen,
	]);

	useEffect(() => {
		const previousId = effectServerIdRef.current;
		if (previousId !== server.id) {
			effectServerIdRef.current = server.id;
			if (inFlightServerRef.current === previousId) {
				abortUpdate();
				setServerAgentUpdateState(previousId, null);
			}
		}
		inFlightServerRef.current = isInFlight ? server.id : null;
	}, [isInFlight, server.id, abortUpdate]);

	useEffect(() => {
		return () => {
			if (inFlightServerRef.current) {
				abortUpdate();
				setServerAgentUpdateState(inFlightServerRef.current, null);
				inFlightServerRef.current = null;
			}
		};
	}, [abortUpdate]);

	useEffect(() => {
		if (!started || !upToDate || upToDateHandledRef.current) return;
		upToDateHandledRef.current = true;
		setServerAgentUpdateState(server.id, null);
		const version = toVersion || stripVersionPrefix(server.agent_version);
		toast.info(`${server.name} is already on ${version}`);
		onOpenChange(false);
	}, [started, upToDate, server.id, server.name, server.agent_version, toVersion, onOpenChange]);

	useEffect(() => {
		if (!started || upToDate) return;
		if (phase === "failed" || phase === "not-back") {
			setServerAgentUpdateState(server.id, null);
			return;
		}
		if (phase === "done") {
			setServerAgentUpdateState(server.id, null);
			if (!doneToastSentRef.current) {
				doneToastSentRef.current = true;
				const effectiveBackMs = backAtMs || restartNowMs || update.state.completedAt;
				const seconds = secondsBetween(update.state.completedAt, effectiveBackMs);
				toast.success(`Agent updated on ${server.name}`, {
					description: `Now on ${toVersion}${seconds > 0 ? ` · back online in ${seconds} s` : ""}`,
					action: {
						label: "Details",
						onClick: () => {
							setResetOnNextOpen(false);
							onOpenChange(true);
						},
					},
				});
			}
			return;
		}
		if (step === "done") {
			setServerAgentUpdateState(server.id, { phase: "restarting", fromVersion, toVersion });
			return;
		}
		setServerAgentUpdateState(server.id, { phase: "updating", fromVersion, toVersion });
	}, [
		started,
		upToDate,
		phase,
		step,
		server.id,
		server.name,
		fromVersion,
		toVersion,
		update.state.completedAt,
		backAtMs,
		restartNowMs,
		onOpenChange,
	]);

	function close() {
		if (phase === "done" || phase === "failed" || phase === "not-back") {
			setResetOnNextOpen(true);
		}
		onOpenChange(false);
	}

	async function handleStart() {
		if (isInFlight) return;
		update.reset();
		doneToastSentRef.current = false;
		upToDateHandledRef.current = false;
		setResetOnNextOpen(false);
		setWentOffline(false);
		setTimedOut(false);
		setTimedOutAt(0);
		setBackAtMs(0);
		setRestartStartedAt(0);
		setRestartNowMs(0);
		setRestartBaselineLastSeenMs(parseTimestampMs(server.last_seen));
		setStarted(true);
		setServerAgentUpdateState(server.id, { phase: "updating", fromVersion, toVersion });
		if (canMuteAlerts && mute) {
			try {
				await createAgentMuteWindow(server.id, server.name);
			} catch (err) {
				toast.error(`Could not mute the alerts: ${(err as Error).message}`);
			}
		}
		update.mutate(server.id);
	}

	function handleRetry() {
		update.reset();
		doneToastSentRef.current = false;
		upToDateHandledRef.current = false;
		setServerAgentUpdateState(server.id, null);
		setStarted(false);
		setTimedOut(false);
		setTimedOutAt(0);
		setBackAtMs(0);
		setRestartStartedAt(0);
		setRestartNowMs(0);
		setResetOnNextOpen(false);
	}

	async function copyCommands() {
		const commands =
			runtime === "docker"
				? [
						"docker ps -a --filter name=dockeeper-agent",
						"docker logs --tail 50 dockeeper-agent",
						"docker restart dockeeper-agent",
					].join("\n")
				: [
						"systemctl status dockeeper-agent",
						"journalctl -u dockeeper-agent -n 50",
						"",
						"mv /usr/local/bin/dockeeper-agent.backup /usr/local/bin/dockeeper-agent",
						"systemctl restart dockeeper-agent",
					].join("\n");
		try {
			if (!navigator.clipboard?.writeText) {
				throw new Error("Clipboard unavailable");
			}
			await navigator.clipboard.writeText(commands);
			toast.success("Commands copied");
		} catch {
			toast.error("Could not copy the commands");
		}
	}

	const failedError = rolledBack
		? `Agent reconnected on ${cleanCurrent || server.agent_version} instead of ${toVersion}.`
		: update.state.error;
	const failedAtStep = rolledBack ? "uploading" : update.state.failedAtStep;
	const effectiveBackMs = backAtMs || restartNowMs || update.state.completedAt;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent showCloseButton={false} className="gap-4 p-[22px] sm:max-w-[500px]">
				{phase === "confirm" ? (
					<ConfirmBody
						server={server}
						plan={plan}
						loading={planQuery.isLoading}
						planError={
							planQuery.isError ? planQuery.error?.message || "Couldn't load update plan" : ""
						}
						onRetryPlan={() => void planQuery.refetch()}
						canMuteAlerts={canMuteAlerts}
						mute={mute}
						onMuteChange={setMute}
						onStart={handleStart}
						onClose={close}
					/>
				) : null}

				{phase === "progress" ? (
					<ProgressBody
						server={server}
						step={step}
						fromVersion={fromVersion}
						toVersion={toVersion}
						bytes={update.state.bytes}
						chunkBytes={update.state.chunkBytes}
						fileName={fileName}
						onClose={close}
					/>
				) : null}

				{phase === "done" ? (
					<DoneBody
						server={server}
						toVersion={toVersion}
						bytes={update.state.bytes}
						fileName={fileName}
						completedAt={update.state.completedAt}
						backAtMs={effectiveBackMs}
						onClose={close}
					/>
				) : null}

				{phase === "failed" ? (
					<FailedBody
						server={server}
						error={failedError}
						failedAtStep={failedAtStep}
						fromVersion={fromVersion}
						bytes={update.state.bytes}
						fileName={fileName}
						onRetry={handleRetry}
						onClose={close}
					/>
				) : null}

				{phase === "not-back" ? (
					<NotBackBody
						server={server}
						runtime={runtime}
						fromVersion={fromVersion}
						bytes={update.state.bytes}
						completedAt={update.state.completedAt}
						timedOutAt={timedOutAt}
						onCopy={() => void copyCommands()}
						onClose={close}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	);
}

interface HeaderProps {
	icon: ReactNode;
	tone: string;
	title: string;
	sub: string;
	onClose: () => void;
}

function Header({ icon, tone, title, sub, onClose }: HeaderProps) {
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

interface ConfirmBodyProps {
	server: ServerRecord;
	plan: AgentUpdatePlan | undefined;
	loading: boolean;
	planError: string;
	onRetryPlan: () => void;
	canMuteAlerts: boolean;
	mute: boolean;
	onMuteChange: (value: boolean) => void;
	onStart: () => void;
	onClose: () => void;
}

function ConfirmBody({
	server,
	plan,
	loading,
	planError,
	onRetryPlan,
	canMuteAlerts,
	mute,
	onMuteChange,
	onStart,
	onClose,
}: ConfirmBodyProps) {
	const os = server.os || "linux";
	const arch = server.arch || "amd64";
	const source = plan?.source ?? "";
	const rawFromVersion = plan?.from_version ?? server.agent_version;
	const rawToVersion = plan?.to_version ?? "";
	const fromVersion = stripVersionPrefix(rawFromVersion) || rawFromVersion;
	const toVersion = stripVersionPrefix(rawToVersion) || rawToVersion;
	const fileName = agentAssetName(source, toVersion, os, arch);
	const runtime = plan?.agent_runtime ?? server.agent_runtime ?? "";

	return (
		<>
			<Header
				icon={<Download className="size-4" aria-hidden />}
				tone="bg-secondary text-foreground"
				title={`Update the agent on ${server.name}?`}
				sub={`${server.name} › Update agent`}
				onClose={onClose}
			/>

			<div className="flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
				<span className="rounded-md border border-border px-[7px] py-0.5 font-mono text-[12px] leading-normal text-muted-foreground">
					{fromVersion}
				</span>
				<ArrowRight className="size-3.5 text-subtle" aria-hidden />
				<span className="rounded-md bg-primary/15 px-[7px] py-0.5 font-mono text-[12px] leading-normal font-semibold text-primary">
					{toVersion}
				</span>
				<span className="font-mono text-[11px] leading-normal whitespace-nowrap text-subtle">
					{os}/{arch}
				</span>
				<span className="flex-1" />
				{source === "release" ? (
					<a
						href={releaseNotesUrl(toVersion)}
						target="_blank"
						rel="noreferrer"
						className="flex items-center gap-1 text-[12px] leading-normal font-medium whitespace-nowrap"
					>
						Release notes
						<ArrowUpRight className="size-3" aria-hidden />
					</a>
				) : source === "bundled" ? (
					<span className="font-mono text-[11px] leading-normal whitespace-nowrap text-subtle">
						bundled
					</span>
				) : null}
			</div>

			<div className="flex flex-col gap-2.5">
				<div className="flex items-start gap-2.5">
					<Download className="mt-0.5 size-3.5 shrink-0 text-subtle" aria-hidden />
					<p className="flex-1 text-[12px] leading-[17px] text-muted-foreground">
						{source === "bundled"
							? `The manager sends the agent binary bundled with it (${toVersion}).`
							: `The manager downloads ${fileName} from GitHub and checks it against checksums.txt.`}
					</p>
				</div>
				<div className="flex items-start gap-2.5">
					<ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-subtle" aria-hidden />
					<p className="flex-1 text-[12px] leading-[17px] text-muted-foreground">
						The agent checks the SHA-256 again, keeps the old binary as dockeeper-agent.backup and
						swaps in the new one.
					</p>
				</div>
				<div className="flex items-start gap-2.5">
					<RotateCcw className="mt-0.5 size-3.5 shrink-0 text-subtle" aria-hidden />
					<p className="flex-1 text-[12px] leading-[17px] text-muted-foreground">
						systemd restarts the agent within 5 s. Containers and apps keep running.
					</p>
				</div>
			</div>

			{runtime === "docker" ? (
				<div className="flex flex-col gap-1 rounded-lg border border-border bg-warning/10 px-3 py-2.5">
					<p className="text-[12px] leading-[17px] text-muted-foreground">
						The agent runs in a container. Recreating the container reverts the binary to the
						version of the image.
					</p>
				</div>
			) : null}

			<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
				<p className="text-[12px] leading-[17px] text-muted-foreground">
					For a few seconds {server.name} shows offline: terminals and log streams close, and a
					health check that runs then fails with no active channel.
				</p>
			</div>

			{canMuteAlerts ? (
				<label className="flex items-start gap-2.5">
					<Checkbox
						checked={mute}
						onCheckedChange={(value) => onMuteChange(value === true)}
						className="mt-0.5"
						aria-label={`Mute alerts on ${server.name} for ${MUTE_MINUTES} min`}
					/>
					<span className="flex flex-1 flex-col gap-0.5">
						<span className="text-[13px] leading-normal">
							Mute alerts on {server.name} for {MUTE_MINUTES} min
						</span>
						<span className="text-[12px] leading-normal text-subtle">
							Adds a one-off blackout window for this server.
						</span>
					</span>
				</label>
			) : null}

			{planError ? (
				<div className="flex items-center justify-between gap-2 border-l-2 border-destructive bg-destructive/10 px-3 py-2.5">
					<p className="font-mono text-[11px] leading-4 text-muted-foreground">{planError}</p>
					<Button variant="ghost" size="xs" onClick={onRetryPlan}>
						<RotateCcw className="size-3" aria-hidden />
						Retry
					</Button>
				</div>
			) : null}

			<DialogFooter className="gap-2 pt-1">
				<Button variant="ghost" onClick={onClose}>
					Cancel
				</Button>
				<Button onClick={onStart} disabled={loading || !!planError || !plan?.available}>
					<Download className="size-3.5" aria-hidden />
					Update agent
				</Button>
			</DialogFooter>
		</>
	);
}

interface ProgressBodyProps {
	server: ServerRecord;
	step: string;
	fromVersion: string;
	toVersion: string;
	bytes: number;
	chunkBytes: number;
	fileName: string;
	onClose: () => void;
}

function ProgressBody({
	server,
	step,
	fromVersion,
	toVersion,
	bytes,
	chunkBytes,
	fileName,
	onClose,
}: ProgressBodyProps) {
	const size = bytes ? formatBytes(bytes) : "";
	const chunks = chunkLabel(chunkBytes);
	const downloaded = step === "downloading" || step === "uploading" || step === "done";
	const sending = step === "downloading";
	const swapping = step === "uploading";
	const finished = step === "done";

	const steps: Step[] = [
		{
			label: `Downloaded ${fileName}`,
			meta: size,
			state: downloaded ? "done" : "active",
		},
		{
			label: "Sending it over the agent's connection",
			meta: chunks,
			state: sending ? "active" : swapping || finished ? "done" : "pending",
		},
		{
			label: "Agent checks the SHA-256 and swaps the binary",
			meta: "agent",
			state: swapping ? "active" : finished ? "done" : "pending",
		},
		{
			label: "Agent restarts and reconnects",
			meta: "≈ 5 s",
			state: finished ? "active" : "pending",
		},
	];

	return (
		<>
			<Header
				icon={<Download className="size-4" aria-hidden />}
				tone="bg-secondary text-foreground"
				title={`Updating ${server.name} to ${toVersion}`}
				sub={`Agent · ${fromVersion} → ${toVersion}`}
				onClose={onClose}
			/>

			<StepList steps={steps} />

			<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
				<p className="text-[12px] leading-[17px] text-muted-foreground">
					You can close this window. The manager keeps sending for up to 5 min, and the server
					header shows when the agent is back.
				</p>
			</div>

			<DialogFooter className="gap-2 pt-1">
				<span className="flex flex-1 items-center gap-1.5 text-[12px] leading-normal text-subtle">
					<Info className="size-[13px]" aria-hidden />
					Containers keep running during the update
				</span>
				<Button variant="ghost" onClick={onClose}>
					Close
				</Button>
			</DialogFooter>
		</>
	);
}

interface DoneBodyProps {
	server: ServerRecord;
	toVersion: string;
	bytes: number;
	fileName: string;
	completedAt: number;
	backAtMs: number;
	onClose: () => void;
}

function DoneBody({
	server,
	toVersion,
	bytes,
	fileName,
	completedAt,
	backAtMs,
	onClose,
}: DoneBodyProps) {
	const size = bytes ? formatBytes(bytes) : "";
	const seconds = secondsBetween(completedAt, backAtMs);
	const steps: Step[] = [
		{ label: `Downloaded ${fileName}`, meta: size, state: "done" },
		{ label: "Sent and checked", meta: "sha256", state: "done" },
		{ label: "Binary swapped, old one kept", meta: "backup", state: "done" },
		{ label: "Agent restarted and reconnected", meta: `${seconds} s`, state: "done" },
	];

	return (
		<>
			<Header
				icon={<CircleCheck className="size-4" aria-hidden />}
				tone="bg-primary/15 text-primary"
				title={`${server.name} runs agent ${toVersion}`}
				sub={`Updated at ${formatClock(completedAt)} · back online in ${seconds} s`}
				onClose={onClose}
			/>

			<StepList steps={steps} />

			<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
				<p className="text-[12px] leading-[17px] text-muted-foreground">
					The old binary stays at /usr/local/bin/dockeeper-agent.backup until the next update
					replaces it.
				</p>
			</div>

			<DialogFooter className="gap-2 pt-1">
				<Button onClick={onClose}>Done</Button>
			</DialogFooter>
		</>
	);
}

interface FailedBodyProps {
	server: ServerRecord;
	error: string;
	failedAtStep?: AgentUpdateStep;
	fromVersion: string;
	bytes: number;
	fileName: string;
	onRetry: () => void;
	onClose: () => void;
}

function buildFailedSteps(
	error: string,
	failedAtStep: AgentUpdateStep | undefined,
	fileName: string,
	size: string,
): Step[] {
	const lower = error.toLowerCase();
	const step3Error =
		failedAtStep === "uploading" || lower.includes("checksum") || lower.includes("sha256");
	if (step3Error) {
		return [
			{ label: `Downloaded ${fileName}`, meta: size, state: "done" },
			{ label: "Sent over the agent's connection", meta: size, state: "done" },
			{ label: "The SHA-256 on the agent didn't match", meta: "sha256", state: "failed" },
			{ label: "Swap the binary and restart", meta: "skipped", state: "skipped" },
		];
	}
	if (failedAtStep === "downloading") {
		return [
			{ label: `Downloaded ${fileName}`, meta: size, state: "done" },
			{ label: "Send over the agent's connection", meta: "failed", state: "failed" },
			{ label: "Check SHA-256 on the agent", meta: "skipped", state: "skipped" },
			{ label: "Swap the binary and restart", meta: "skipped", state: "skipped" },
		];
	}
	return [
		{ label: `Prepare ${fileName}`, meta: "failed", state: "failed" },
		{ label: "Send over the agent's connection", meta: "skipped", state: "skipped" },
		{ label: "Check SHA-256 on the agent", meta: "skipped", state: "skipped" },
		{ label: "Swap the binary and restart", meta: "skipped", state: "skipped" },
	];
}

function FailedBody({
	server,
	error,
	failedAtStep,
	fromVersion,
	bytes,
	fileName,
	onRetry,
	onClose,
}: FailedBodyProps) {
	const size = bytes ? formatBytes(bytes) : "";
	const steps = buildFailedSteps(error, failedAtStep, fileName, size);

	async function copyError() {
		try {
			if (!navigator.clipboard?.writeText) {
				throw new Error("Clipboard unavailable");
			}
			await navigator.clipboard.writeText(error);
			toast.success("Error copied");
		} catch {
			toast.error("Could not copy the error");
		}
	}

	return (
		<>
			<Header
				icon={<CircleX className="size-4" aria-hidden />}
				tone="bg-destructive/15 text-destructive"
				title="The agent wasn't updated"
				sub={`${server.name} · still on ${fromVersion}`}
				onClose={onClose}
			/>

			<StepList steps={steps} />

			<div className="flex flex-col gap-1 border-l-2 border-destructive bg-destructive/10 px-3 py-2.5">
				<p className="font-mono text-[11px] leading-4 text-muted-foreground">{error}</p>
			</div>

			<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
				<p className="text-[12px] leading-[17px] text-muted-foreground">
					Nothing changed: the agent threw the file away before touching its binary. {server.name}{" "}
					stayed online on {fromVersion}.
				</p>
			</div>

			<DialogFooter className="gap-2 pt-1">
				<span className="flex-1" />
				<Button variant="ghost" onClick={() => void copyError()}>
					<Copy className="size-3.5" aria-hidden />
					Copy error
				</Button>
				<Button variant="secondary" onClick={onRetry}>
					<RotateCcw className="size-3.5" aria-hidden />
					Try again
				</Button>
			</DialogFooter>
		</>
	);
}

interface NotBackBodyProps {
	server: ServerRecord;
	runtime: string;
	fromVersion: string;
	bytes: number;
	completedAt: number;
	timedOutAt: number;
	onCopy: () => void;
	onClose: () => void;
}

function NotBackBody({
	server,
	runtime,
	fromVersion,
	bytes,
	completedAt,
	timedOutAt,
	onCopy,
	onClose,
}: NotBackBodyProps) {
	const size = bytes ? formatBytes(bytes) : "";
	const swapClock = formatClock(completedAt);
	const timeoutClock = formatClock(timedOutAt);
	const steps: Step[] = [
		{ label: "Downloaded and sent", meta: size, state: "done" },
		{ label: "SHA-256 matched, binary swapped", meta: "backup", state: "done" },
		{ label: "No reconnect after 2 min", meta: timeoutClock || "offline", state: "failed" },
	];

	return (
		<>
			<Header
				icon={<Unplug className="size-4" aria-hidden />}
				tone="bg-warning/15 text-warning"
				title={`${server.name} hasn't reconnected`}
				sub={`Binary swapped${swapClock ? ` at ${swapClock}` : ""} · offline for 2 min`}
				onClose={onClose}
			/>

			<StepList steps={steps} />

			<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
				{runtime === "docker" ? (
					<>
						<p className="text-[12px] leading-[17px] text-muted-foreground">
							Check the agent container on the host:
						</p>
						<p className="font-mono text-[11px] leading-4 text-muted-foreground">
							docker ps -a --filter name=dockeeper-agent
							<br />
							docker logs --tail 50 dockeeper-agent
							<br />
							docker restart dockeeper-agent
						</p>
					</>
				) : (
					<>
						<p className="text-[12px] leading-[17px] text-muted-foreground">
							Check the service on the server:
						</p>
						<p className="font-mono text-[11px] leading-4 text-muted-foreground">
							systemctl status dockeeper-agent
							<br />
							journalctl -u dockeeper-agent -n 50
						</p>
						<p className="text-[12px] leading-[17px] text-muted-foreground">
							To go back to {fromVersion}:
						</p>
						<p className="font-mono text-[11px] leading-4 text-muted-foreground">
							mv /usr/local/bin/dockeeper-agent.backup /usr/local/bin/dockeeper-agent
							<br />
							systemctl restart dockeeper-agent
						</p>
					</>
				)}
			</div>

			<DialogFooter className="gap-2 pt-1">
				<span className="flex flex-1 items-center gap-1.5 text-[12px] leading-normal text-subtle">
					<Info className="size-[13px]" aria-hidden />
					The page keeps the last report
				</span>
				<Button variant="ghost" onClick={onClose}>
					Close
				</Button>
				<Button variant="secondary" onClick={onCopy}>
					<Copy className="size-3.5" aria-hidden />
					Copy commands
				</Button>
			</DialogFooter>
		</>
	);
}
