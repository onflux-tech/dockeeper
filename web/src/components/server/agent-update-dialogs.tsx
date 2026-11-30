import { useEffect, useState, type ReactNode } from "react";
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
import { useAgentUpdate, useAgentUpdatePlan, type AgentUpdatePlan } from "@/hooks/use-settings";
import { getAccessToken } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ServerRecord } from "@/types/pocketbase";

const RECONNECT_TIMEOUT_MS = 2 * 60 * 1000;
const MUTE_MINUTES = 10;

type StepState = "done" | "active" | "pending" | "failed" | "skipped";

interface Step {
	label: string;
	meta: string;
	state: StepState;
}

function agentAssetName(source: string, version: string, os: string, arch: string): string {
	const clean = version.replace(/^v/, "");
	return source === "bundled"
		? `dockeeper-agent-${os}-${arch}`
		: `dockeeper-agent_${clean}_${os}_${arch}.tar.gz`;
}

function releaseNotesUrl(version: string): string {
	return `https://github.com/onflux-tech/dockeeper/releases/tag/v${version.replace(/^v/, "")}`;
}

function chunkLabel(bytes: number): string {
	if (!bytes) return "";
	return `${Math.round(bytes / 1024)} KB chunks`;
}

function formatClock(timestamp: number): string {
	if (!timestamp) return "";
	return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function secondsBetween(completedAt: number, backAt: Date | null): number {
	if (!completedAt || !backAt) return 0;
	return Math.max(0, Math.round((backAt.getTime() - completedAt) / 1000));
}

async function createMuteWindow(server: ServerRecord) {
	const token = getAccessToken();
	const start = new Date();
	const end = new Date(start.getTime() + MUTE_MINUTES * 60 * 1000);
	const res = await fetch("/api/dk/blackout-windows", {
		method: "POST",
		headers: {
			...(token ? { Authorization: token } : {}),
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			name: `Agent update · ${server.name}`,
			start_time: start.toISOString(),
			end_time: end.toISOString(),
			duration_minutes: MUTE_MINUTES,
			server_ids: [server.id],
			enabled: true,
		}),
	});
	if (!res.ok) {
		const body = await res.json().catch(() => ({ error: res.statusText }));
		throw new Error(body.error || res.statusText);
	}
}

function StepIcon({ state }: { state: StepState }) {
	if (state === "done") return <CircleCheck className="size-[15px] text-primary" aria-hidden />;
	if (state === "active") return <LoaderCircle className="size-[15px] text-primary" aria-hidden />;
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
	const [started, setStarted] = useState(false);
	const [mute, setMute] = useState(false);
	const [wentOffline, setWentOffline] = useState(server.status === "offline");
	const [timedOut, setTimedOut] = useState(false);
	const [backAt, setBackAt] = useState<Date | null>(null);
	const [prevOpen, setPrevOpen] = useState(open);
	const [prevStatus, setPrevStatus] = useState(server.status);
	const update = useAgentUpdate();
	const planQuery = useAgentUpdatePlan(server.id, open);
	const plan = planQuery.data;

	if (open !== prevOpen) {
		setPrevOpen(open);
		if (open) {
			setStarted(false);
			setMute(false);
			setWentOffline(false);
			setTimedOut(false);
			setBackAt(null);
		}
	}

	if (server.status !== prevStatus) {
		setPrevStatus(server.status);
		if (server.status === "offline") setWentOffline(true);
		if (server.status === "online" && prevStatus === "offline") setBackAt(new Date());
	}

	const step = update.state.step;
	useEffect(() => {
		if (step !== "done") return;
		const timer = setTimeout(() => setTimedOut(true), RECONNECT_TIMEOUT_MS);
		return () => clearTimeout(timer);
	}, [step]);

	const backOnline = wentOffline && server.status === "online";

	const phase = !started
		? "confirm"
		: step === "error"
			? "failed"
			: step === "done"
				? backOnline || (timedOut && server.status === "online")
					? "done"
					: timedOut
						? "not-back"
						: "progress"
				: "progress";

	const os = server.os || "linux";
	const arch = server.arch || "amd64";
	const source = update.state.source || plan?.source || "";
	const fromVersion = update.state.fromVersion || plan?.from_version || server.agent_version || "";
	const toVersion = update.state.toVersion || plan?.to_version || "";
	const fileName = agentAssetName(source, toVersion, os, arch);

	function close() {
		onOpenChange(false);
	}

	async function handleStart() {
		update.reset();
		setStarted(true);
		if (mute) {
			try {
				await createMuteWindow(server);
			} catch (err) {
				toast.error(`Could not mute the alerts: ${(err as Error).message}`);
			}
		}
		update.mutate(server.id);
	}

	function handleRetry() {
		update.reset();
		setStarted(false);
		setTimedOut(false);
	}

	function copyCommands() {
		const commands = [
			"systemctl status dockeeper-agent",
			"journalctl -u dockeeper-agent -n 50",
			"",
			"mv /usr/local/bin/dockeeper-agent.backup /usr/local/bin/dockeeper-agent",
			"systemctl restart dockeeper-agent",
		].join("\n");
		void navigator.clipboard.writeText(commands);
		toast.success("Commands copied");
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent showCloseButton={false} className="gap-4 p-[22px] sm:max-w-[500px]">
				{phase === "confirm" ? (
					<ConfirmBody
						server={server}
						plan={plan}
						loading={planQuery.isLoading}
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
						backAt={backAt}
						onClose={close}
					/>
				) : null}

				{phase === "failed" ? (
					<FailedBody
						server={server}
						error={update.state.error}
						fromVersion={fromVersion}
						toVersion={toVersion}
						bytes={update.state.bytes}
						fileName={fileName}
						onRetry={handleRetry}
						onClose={close}
					/>
				) : null}

				{phase === "not-back" ? (
					<NotBackBody
						server={server}
						fromVersion={fromVersion}
						bytes={update.state.bytes}
						onCopy={copyCommands}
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
	mute: boolean;
	onMuteChange: (value: boolean) => void;
	onStart: () => void;
	onClose: () => void;
}

function ConfirmBody({
	server,
	plan,
	loading,
	mute,
	onMuteChange,
	onStart,
	onClose,
}: ConfirmBodyProps) {
	const os = server.os || "linux";
	const arch = server.arch || "amd64";
	const source = plan?.source ?? "";
	const fromVersion = plan?.from_version ?? server.agent_version;
	const toVersion = plan?.to_version ?? "";
	const fileName = agentAssetName(source, toVersion, os, arch);
	const runtime = plan?.agent_runtime ?? "";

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

			<DialogFooter className="gap-2 pt-1">
				<Button variant="ghost" onClick={onClose}>
					Cancel
				</Button>
				<Button onClick={onStart} disabled={loading || !plan?.available}>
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
	backAt: Date | null;
	onClose: () => void;
}

function DoneBody({
	server,
	toVersion,
	bytes,
	fileName,
	completedAt,
	backAt,
	onClose,
}: DoneBodyProps) {
	const size = bytes ? formatBytes(bytes) : "";
	const steps: Step[] = [
		{ label: `Downloaded ${fileName}`, meta: size, state: "done" },
		{ label: "Sent and checked", meta: "sha256", state: "done" },
		{ label: "Binary swapped, old one kept", meta: "backup", state: "done" },
		{ label: "Agent restarted and reconnected", meta: "online", state: "done" },
	];

	return (
		<>
			<Header
				icon={<CircleCheck className="size-4" aria-hidden />}
				tone="bg-primary/15 text-primary"
				title={`${server.name} runs agent ${toVersion}`}
				sub={`Updated at ${formatClock(completedAt)} · back online in ${secondsBetween(completedAt, backAt)} s`}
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
	fromVersion: string;
	toVersion: string;
	bytes: number;
	fileName: string;
	onRetry: () => void;
	onClose: () => void;
}

function FailedBody({
	server,
	error,
	fromVersion,
	toVersion,
	bytes,
	fileName,
	onRetry,
	onClose,
}: FailedBodyProps) {
	const size = bytes ? formatBytes(bytes) : "";
	const steps: Step[] = [
		{ label: `Downloaded ${fileName}`, meta: size, state: "done" },
		{ label: "Sent over the agent's connection", meta: size, state: "done" },
		{ label: "The agent rejected the binary", meta: "sha256", state: "failed" },
		{ label: "Swap the binary and restart", meta: "skipped", state: "skipped" },
	];

	function copyError() {
		void navigator.clipboard.writeText(error);
		toast.success("Error copied");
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
					Nothing changed: {server.name} stayed on {fromVersion}. The target was {toVersion}.
				</p>
			</div>

			<DialogFooter className="gap-2 pt-1">
				<span className="flex-1" />
				<Button variant="ghost" onClick={copyError}>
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
	fromVersion: string;
	bytes: number;
	onCopy: () => void;
	onClose: () => void;
}

function NotBackBody({ server, fromVersion, bytes, onCopy, onClose }: NotBackBodyProps) {
	const size = bytes ? formatBytes(bytes) : "";
	const steps: Step[] = [
		{ label: "Downloaded and sent", meta: size, state: "done" },
		{ label: "SHA-256 matched, binary swapped", meta: "backup", state: "done" },
		{ label: "No reconnect after 2 min", meta: "offline", state: "failed" },
	];

	return (
		<>
			<Header
				icon={<Unplug className="size-4" aria-hidden />}
				tone="bg-warning/15 text-warning"
				title={`${server.name} hasn't reconnected`}
				sub="Binary swapped · offline for 2 min"
				onClose={onClose}
			/>

			<StepList steps={steps} />

			<div className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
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
