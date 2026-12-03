import { useState } from "react";
import {
	ArrowDown,
	Ban,
	CircleCheck,
	CircleDashed,
	CircleX,
	Download,
	Info,
	Loader,
	LoaderCircle,
} from "lucide-react";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useServers } from "@/hooks/use-servers";
import { formatBytes, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
	isPullActive,
	layerState,
	pullBytes,
	pullKey,
	pullPercent,
	usePullStore,
	type PullJob,
	type PullLayer,
	type PullView,
} from "@/stores/pull-store";
import type { ServerRecord } from "@/types/pocketbase";
import { serverBlockedReason } from "@/lib/image-view";

export function PullDialog() {
	const view = usePullStore((state) => state.view);
	const jobs = usePullStore((state) => state.jobs);
	const close = usePullStore((state) => state.close);
	const forget = usePullStore((state) => state.forget);

	if (!view) return null;

	const running = Object.values(jobs).some((job) => job.ref === view.ref && isPullActive(job));
	const dismiss = () => {
		close();
		if (!running && view.ref) forget(view.ref);
	};

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : dismiss())}>
			<ResourceDialogContent className="gap-5 p-[23px]">
				<PullBody
					key={`${view.fleet ? "fleet" : "one"}:${view.serverIDs.join(",")}`}
					view={view}
					onDismiss={dismiss}
				/>
			</ResourceDialogContent>
		</Dialog>
	);
}

function PullBody({ view, onDismiss }: { view: PullView; onDismiss: () => void }) {
	const { data } = useServers();
	const servers = data ?? [];
	const byID = new Map(servers.map((server) => [server.id, server]));
	const jobsByKey = usePullStore((state) => state.jobs);
	const start = usePullStore((state) => state.start);
	const cancel = usePullStore((state) => state.cancel);
	const open = usePullStore((state) => state.open);

	const [draft, setDraft] = useState("");
	const [unchecked, setUnchecked] = useState<string[]>(() =>
		view.selected ? view.serverIDs.filter((id) => !view.selected?.includes(id)) : [],
	);

	const jobs = view.serverIDs
		.map((id) => jobsByKey[pullKey(id, view.ref)])
		.filter((job): job is PullJob => !!job);
	const started = !!view.ref && jobs.length > 0;
	const running = jobs.some(isPullActive);
	const eligible = view.serverIDs.filter((id) => !serverBlockedReason(byID.get(id)));
	const selected = view.fleet ? eligible.filter((id) => !unchecked.includes(id)) : view.serverIDs;
	const reference = (view.ref || draft).trim();
	const nameOf = (id: string) => byID.get(id)?.name ?? id;
	const blockedAlone =
		!view.fleet && !started && data ? serverBlockedReason(byID.get(view.serverIDs[0] ?? "")) : "";
	const where = view.fleet
		? `on ${plural(started ? jobs.length : selected.length, "server")}`
		: `on ${nameOf(view.serverIDs[0] ?? "")}`;

	const submit = (event: { preventDefault: () => void }) => {
		event.preventDefault();
		if (!reference || selected.length === 0 || running || blockedAlone) return;
		open({ ...view, ref: reference });
		start(selected, reference);
	};

	const job = view.fleet ? undefined : jobs[0];
	const waitingFor =
		jobs.some((item) => item.phase === "queued") && !jobs.some((item) => item.phase === "pulling")
			? Object.values(jobsByKey).find((item) => item.ref === view.ref && item.phase === "pulling")
			: undefined;

	return (
		<>
			<ResourceDialogHeader
				icon={Download}
				title="Pull image"
				description={where}
				onServer
				onClose={onDismiss}
			/>

			<form id="pull-image" onSubmit={submit} className="flex flex-col gap-1.5">
				<label htmlFor="pull-image-ref" className="text-[13px] font-medium text-muted-foreground">
					Image
				</label>
				<Input
					id="pull-image-ref"
					className="h-9 bg-background font-mono text-sm disabled:opacity-60"
					placeholder="e.g. nginx:latest, postgres:16-alpine"
					autoComplete="off"
					autoFocus={!view.ref}
					data-autofocus={view.ref ? undefined : true}
					spellCheck={false}
					value={view.ref || draft}
					onChange={(event) => setDraft(event.target.value)}
					disabled={!!view.ref}
				/>
			</form>

			{blockedAlone ? (
				<p role="alert" className="text-[13px] leading-5 wrap-anywhere text-destructive">
					{nameOf(view.serverIDs[0] ?? "")}: {blockedAlone}
				</p>
			) : null}

			{view.fleet ? (
				<FleetTargets
					view={view}
					jobs={jobs}
					byID={byID}
					started={started}
					selected={selected}
					onToggle={(id) =>
						setUnchecked((current) =>
							current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
						)
					}
					onRetry={(id) => start([id], view.ref)}
				/>
			) : job ? (
				<ServerProgress job={job} onRetry={() => start([job.serverID], view.ref)} />
			) : null}

			{waitingFor ? (
				<p className="text-xs leading-[17px] wrap-anywhere text-subtle">
					Waiting for the pull on {nameOf(waitingFor.serverID)}. One server at a time.
				</p>
			) : null}

			{running ? (
				<p className="flex items-center gap-1.5 text-xs leading-[17px] text-subtle">
					<Info className="size-3 shrink-0" aria-hidden />
					Closing keeps the pull running; progress moves to a toast.
				</p>
			) : null}

			<div className="flex flex-wrap items-center justify-end gap-2 pt-1">
				{running ? (
					<>
						<Button
							key="cancel-pull"
							variant="ghost"
							onClick={() => {
								cancel(view.ref, view.serverIDs);
								onDismiss();
							}}
						>
							Cancel pull
						</Button>
						<Button key="background" variant="secondary" autoFocus onClick={onDismiss}>
							Run in background
						</Button>
					</>
				) : started ? (
					<Button key="close" variant="secondary" onClick={onDismiss}>
						Close
					</Button>
				) : (
					<>
						<Button key="cancel" variant="ghost" onClick={onDismiss}>
							Cancel
						</Button>
						<Button
							key="pull"
							type="submit"
							form="pull-image"
							className="has-[>svg]:px-3.5"
							disabled={!reference || selected.length === 0 || !!blockedAlone}
						>
							<Download />
							Pull
						</Button>
					</>
				)}
			</div>
		</>
	);
}

function layerText(layer: PullLayer): string {
	const state = layerState(layer);
	if (state === "done") return layer.status;
	if (state === "waiting") return "Waiting";
	return `${formatBytes(layer.current)} / ${formatBytes(layer.total)}`;
}

const LAYER_ICON = {
	done: { icon: CircleCheck, className: "text-primary" },
	downloading: { icon: ArrowDown, className: "text-subtle" },
	waiting: { icon: CircleDashed, className: "text-subtle" },
};

function Bar({ percent, className, fill }: { percent: number; className: string; fill?: string }) {
	return (
		<span className={cn("block w-full overflow-hidden rounded-full bg-secondary", className)}>
			<span
				className={cn("block h-full rounded-full bg-primary", fill)}
				style={{ width: `${percent}%` }}
			/>
		</span>
	);
}

function duration(job: PullJob): string {
	const seconds = Math.max(0, Math.round(((job.endedAt ?? job.startedAt) - job.startedAt) / 1000));
	return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function ServerProgress({ job, onRetry }: { job: PullJob; onRetry: () => void }) {
	if (job.phase === "failed") {
		return (
			<div role="alert" className="flex items-start gap-2 text-[13px]">
				<CircleX className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />
				<span className="min-w-0 flex-1 wrap-anywhere text-destructive">{job.error}</span>
				<RetryLink onRetry={onRetry} />
			</div>
		);
	}

	const done = job.layers.filter((layer) => layerState(layer) === "done").length;
	const percent = pullPercent(job);
	const queued = job.phase === "queued";
	const label = queued
		? "Queued"
		: job.phase === "done"
			? `Pulled · ${duration(job)}`
			: job.layers.length === 0
				? "Pulling"
				: `Pulling · ${done} of ${plural(job.layers.length, "layer")} done`;

	return (
		<div className="flex flex-col gap-2.5">
			<div className="flex items-center gap-2">
				{job.phase === "done" ? (
					<CircleCheck className="size-3.5 text-primary" aria-hidden />
				) : queued ? (
					<CircleDashed className="size-3.5 text-subtle" aria-hidden />
				) : (
					<LoaderCircle className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
				)}
				<span className="text-[13px] text-muted-foreground">{label}</span>
				<span className="ml-auto font-mono text-[13px] font-medium">{percent}%</span>
			</div>
			<Bar percent={percent} className="h-1.5" />
			{job.layers.length > 0 ? (
				<ul className="flex max-h-56 flex-col gap-2.5 overflow-y-auto rounded-lg border border-border bg-background p-3">
					{job.layers.map((layer) => {
						const state = layerState(layer);
						const { icon: Icon, className } = LAYER_ICON[state];
						return (
							<li key={layer.id} className="flex flex-col gap-1.5">
								<div className="flex items-center gap-2 font-mono text-xs">
									<Icon className={cn("size-3 shrink-0", className)} aria-hidden />
									<span className="truncate text-muted-foreground">{layer.id.slice(0, 12)}</span>
									<span
										className={cn(
											"ml-auto shrink-0",
											state === "downloading" ? "text-foreground" : "text-subtle",
										)}
									>
										{layerText(layer)}
									</span>
								</div>
								{state === "downloading" && layer.total > 0 ? (
									<Bar
										percent={Math.round((layer.current / layer.total) * 100)}
										className="h-[3px]"
										fill="bg-info"
									/>
								) : null}
							</li>
						);
					})}
				</ul>
			) : null}
		</div>
	);
}

function RetryLink({ onRetry }: { onRetry: () => void }) {
	return (
		<button
			type="button"
			className="shrink-0 rounded-sm text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
			onClick={onRetry}
		>
			Retry
		</button>
	);
}

function byteProgress(job: PullJob): string {
	const { current, total } = pullBytes(job);
	if (total === 0) return "Starting";
	const gigabytes = total >= 1024 ** 3;
	const unit = gigabytes ? 1024 ** 3 : 1024 ** 2;
	const digits = gigabytes ? 1 : 0;
	return `${pullPercent(job)}% · ${(current / unit).toFixed(digits)} / ${(total / unit).toFixed(digits)} ${gigabytes ? "GB" : "MB"}`;
}

function summary(jobs: PullJob[]): string {
	return (["done", "pulling", "queued", "failed"] as const)
		.map((phase) => [jobs.filter((job) => job.phase === phase).length, phase] as const)
		.filter(([count]) => count > 0)
		.map(([count, phase]) => `${count} ${phase}`)
		.join(" · ");
}

function FleetTargets({
	view,
	jobs,
	byID,
	started,
	selected,
	onToggle,
	onRetry,
}: {
	view: PullView;
	jobs: PullJob[];
	byID: Map<string, ServerRecord>;
	started: boolean;
	selected: string[];
	onToggle: (id: string) => void;
	onRetry: (id: string) => void;
}) {
	return (
		<div className="flex flex-col gap-2">
			<div className="flex items-center gap-2">
				<span className="text-[13px] font-medium text-muted-foreground">On servers</span>
				{started ? <span className="ml-auto text-xs text-subtle">{summary(jobs)}</span> : null}
			</div>
			<ul className="max-h-64 overflow-y-auto rounded-lg border border-border">
				{[...view.serverIDs]
					.sort(
						(a, b) =>
							Number(!!serverBlockedReason(byID.get(a))) -
							Number(!!serverBlockedReason(byID.get(b))),
					)
					.map((id) => {
						const server = byID.get(id);
						const name = server?.name ?? id;
						const job = jobs.find((item) => item.serverID === id);
						const blocked = serverBlockedReason(server);
						return (
							<li key={id} className="border-t border-border first:border-t-0">
								{started ? (
									<FleetResult
										name={name}
										job={job}
										blocked={blocked}
										onRetry={() => onRetry(id)}
									/>
								) : (
									<label
										className={cn(
											"flex h-[38px] items-center gap-2.5 px-3 text-[13px]",
											blocked && "opacity-50",
										)}
									>
										<Checkbox
											aria-label={name}
											checked={selected.includes(id)}
											disabled={!!blocked}
											onCheckedChange={() => onToggle(id)}
										/>
										<span className="min-w-0 flex-1 truncate">{name}</span>
										{blocked ? <span className="text-xs text-subtle">{blocked}</span> : null}
									</label>
								)}
							</li>
						);
					})}
			</ul>
		</div>
	);
}

function FleetResult({
	name,
	job,
	blocked,
	onRetry,
}: {
	name: string;
	job: PullJob | undefined;
	blocked: string;
	onRetry: () => void;
}) {
	const Icon = !job
		? blocked
			? Ban
			: CircleDashed
		: job.phase === "queued"
			? CircleDashed
			: job.phase === "done"
				? CircleCheck
				: job.phase === "failed"
					? CircleX
					: Loader;
	const tone =
		!job || job.phase === "queued"
			? "text-subtle"
			: job.phase === "failed"
				? "text-destructive"
				: "text-primary";

	return (
		<div className={cn("flex flex-col gap-1.5 px-3 py-2.5", !job && "opacity-50")}>
			<div className="flex items-center gap-2.5">
				<span className="flex size-3.5 shrink-0 overflow-hidden">
					<Icon
						className={cn("size-3.5", tone, job?.phase === "pulling" && "animate-spin")}
						aria-hidden
					/>
				</span>
				<span className="max-w-[50%] shrink-0 truncate text-[13px]">{name}</span>
				<span
					className={cn(
						"ml-auto min-w-0 text-right text-xs wrap-anywhere",
						job?.phase === "failed"
							? "text-destructive"
							: job
								? "text-muted-foreground"
								: "text-subtle",
					)}
				>
					{!job
						? blocked || "not selected"
						: job.phase === "queued"
							? "Queued"
							: job.phase === "done"
								? `Done · ${duration(job)}`
								: job.phase === "failed"
									? job.error
									: byteProgress(job)}
				</span>
				{job?.phase === "failed" ? <RetryLink onRetry={onRetry} /> : null}
			</div>
			{job?.phase === "pulling" ? <Bar percent={pullPercent(job)} className="h-1" /> : null}
		</div>
	);
}
