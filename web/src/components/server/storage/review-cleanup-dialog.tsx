import { useState } from "react";
import { useNavigate } from "react-router";
import {
	Ban,
	CircleCheck,
	CircleDashed,
	CircleX,
	Info,
	LoaderCircle,
	Sparkles,
	Trash2,
	TriangleAlert,
} from "lucide-react";
import { RemovalProgressDialog } from "@/components/images/removal-progress-dialog";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { useBackupRecords } from "@/hooks/use-backups";
import { useImagesList, type ImageListItem } from "@/hooks/use-images";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServerContainers } from "@/hooks/use-server-resources";
import { useServers } from "@/hooks/use-servers";
import { useServerVolumes } from "@/hooks/use-volumes";
import { agoLabel, formatBytes, plural } from "@/lib/format";
import { imageState } from "@/lib/image-view";
import { failedEmpty, isFirstLoad } from "@/lib/query-state";
import {
	BACKUP_RECORDS_LIMIT,
	volumeDisplayName,
	volumeOrigin,
	volumeRows,
} from "@/lib/storage-view";
import { cn } from "@/lib/utils";
import {
	freedBytes,
	stepKey,
	useCleanupStore,
	type CleanupRun,
	type CleanupStep,
} from "@/stores/cleanup-store";
import type { BackupRecordRecord, VolumeRecord } from "@/types/pocketbase";

const VISIBLE_VOLUMES = 4;
const ORIGIN_RANK: Record<string, number> = { anonymous: 0, "no labels": 1 };

interface UnusedVolume {
	volume: VolumeRecord;
	name: string;
	kind: string;
	backedUpAt: string;
}

function totalSize(images: ImageListItem[]): number {
	return images.reduce((sum, image) => sum + image.size, 0);
}

function lastBackup(records: BackupRecordRecord[], volume: string): string {
	return (
		records
			.filter((record) => record.volume_name === volume && record.status === "success")
			.map((record) => record.completed_at || record.started_at)
			.sort()
			.reverse()[0] ?? ""
	);
}

function unusedVolumes(
	volumes: VolumeRecord[],
	containers: Parameters<typeof volumeRows>[1],
	records: BackupRecordRecord[],
): UnusedVolume[] {
	return volumeRows(volumes, containers, [], [])
		.filter((row) => !row.used)
		.map(({ volume }) => {
			const origin = volumeOrigin(volume);
			return {
				volume,
				name: volumeDisplayName(volume),
				kind: origin.startsWith("stack ") ? `named · ${origin}` : origin,
				backedUpAt: lastBackup(records, volume.name),
			};
		})
		.sort(
			(a, b) =>
				Number(!!a.backedUpAt) - Number(!!b.backedUpAt) ||
				(ORIGIN_RANK[a.kind] ?? 2) - (ORIGIN_RANK[b.kind] ?? 2) ||
				a.name.localeCompare(b.name),
		);
}

export function ReviewCleanupDialog({ serverID }: { serverID: string }) {
	const close = useCleanupStore((state) => state.close);

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : close())}>
			<ResourceDialogContent>
				<ReviewBody serverID={serverID} onClose={close} />
			</ResourceDialogContent>
		</Dialog>
	);
}

function ReviewBody({ serverID, onClose }: { serverID: string; onClose: () => void }) {
	const canImages = useHasCapability("images.manage");
	const canVolumes = useHasCapability("volumes.manage");
	const canContainers = useHasCapability("containers.view");
	const canBackups = useHasCapability("backups.view");
	const { data: servers } = useServers();
	const images = useImagesList(canImages);
	const volumes = useServerVolumes(serverID, canVolumes);
	const containers = useServerContainers(serverID, canVolumes && canContainers);
	const records = useBackupRecords(undefined, serverID, 15_000, canVolumes && canBackups);
	const startCleanup = useCleanupStore((state) => state.startCleanup);

	const [mode, setMode] = useState<"dangling" | "all" | "none" | null>(null);
	const [picked, setPicked] = useState<string[]>([]);
	const [showAll, setShowAll] = useState(false);

	const serverName = servers?.find((server) => server.id === serverID)?.name ?? serverID;
	const title = `Review cleanup on ${serverName}`;
	const waiting =
		(canImages && isFirstLoad(images)) ||
		(canVolumes && isFirstLoad(volumes)) ||
		(canVolumes && canContainers && isFirstLoad(containers)) ||
		(canVolumes && canBackups && isFirstLoad(records));
	const failed =
		(canImages && failedEmpty(images)) ||
		(canVolumes && failedEmpty(volumes)) ||
		(canVolumes && canContainers && failedEmpty(containers));
	const history = canBackups ? (records.data ?? null) : null;
	const truncated = (history?.length ?? 0) >= BACKUP_RECORDS_LIMIT;

	if (waiting || failed) {
		return (
			<>
				<ResourceDialogHeader
					icon={failed ? TriangleAlert : LoaderCircle}
					iconClassName={failed ? undefined : "animate-spin"}
					tone={failed ? "warning" : "neutral"}
					title={title}
					description={failed ? "Couldn't load what's unused" : "Checking what's unused"}
					onClose={onClose}
				/>
				<div className="flex justify-end gap-2 pt-1">
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					{failed ? (
						<Button
							variant="secondary"
							onClick={() => {
								void images.refetch();
								void volumes.refetch();
								void containers.refetch();
							}}
						>
							Retry
						</Button>
					) : null}
				</div>
			</>
		);
	}

	const own = canImages ? (images.data ?? []).filter((image) => image.server === serverID) : [];
	const unused = own.filter((image) => imageState(image) !== "used");
	const dangling = own.filter((image) => imageState(image) === "dangling");
	const rows = canVolumes
		? unusedVolumes(
				volumes.data ?? [],
				canContainers ? (containers.data ?? []) : null,
				history ?? [],
			)
		: [];

	if (unused.length === 0 && rows.length === 0) {
		return (
			<>
				<ResourceDialogHeader
					icon={Sparkles}
					tone="success"
					title="Nothing to clean up"
					description={`${serverName} · Storage`}
					onClose={onClose}
				/>
				<Hint>No dangling or unused images and no unused volumes on this server.</Hint>
				<div className="flex justify-end pt-1">
					<Button onClick={onClose}>Close</Button>
				</div>
			</>
		);
	}

	if (mode === null) setMode(dangling.length > 0 ? "dangling" : "none");
	const imageMode = unused.length === 0 || mode === null || mode === "none" ? null : mode;
	const pickedRows = rows.filter((row) => picked.includes(row.volume.id));
	const backupState = (row: UnusedVolume) =>
		row.backedUpAt
			? `backed up ${agoLabel(row.backedUpAt)}`
			: !history
				? ""
				: truncated
					? "backup unknown"
					: "no backup";
	const unprotected = pickedRows.filter((row) => backupState(row) === "no backup").length;
	const frees = imageMode ? totalSize(imageMode === "all" ? unused : dangling) : 0;
	const footnote = [
		imageMode ? `Frees about ${formatBytes(frees)}` : "Removes",
		pickedRows.length > 0
			? `${imageMode ? "plus " : ""}${plural(pickedRows.length, "volume")}`
			: imageMode
				? ""
				: "nothing yet",
	]
		.filter(Boolean)
		.join(" ");
	const subtitle = [
		unused.length > 0 ? `${formatBytes(totalSize(unused))} of images` : "",
		rows.length > 0 ? plural(rows.length, "volume") : "",
	]
		.filter(Boolean)
		.join(" and ");
	const single = unused.length === 0 && rows.length === 1;

	const confirm = () => {
		startCleanup(
			{ id: serverID, name: serverName },
			{
				images: imageMode,
				volumes: pickedRows.map((row) => ({ id: row.volume.id, name: row.volume.name })),
			},
		);
	};

	return (
		<>
			<ResourceDialogHeader
				icon={Sparkles}
				title={title}
				description={`${subtitle} ${single ? "isn't" : "aren't"} used`}
				onClose={onClose}
			/>

			{unused.length > 0 ? (
				<>
					<SectionHead label="IMAGES" meta="pick one" />
					<div role="radiogroup" aria-label="Images to prune" className="flex flex-col gap-2">
						<ImageOption
							label="Dangling only"
							meta={`${dangling.length} · ${formatBytes(totalSize(dangling))}`}
							hint="Untagged images left behind by rebuilds and pulls."
							checked={imageMode === "dangling"}
							disabled={dangling.length === 0}
							onSelect={() => setMode("dangling")}
						/>
						<ImageOption
							label="All unused"
							meta={`${unused.length} · ${formatBytes(totalSize(unused))}`}
							hint="Every image no container uses, running or stopped."
							checked={imageMode === "all"}
							onSelect={() => setMode("all")}
						/>
					</div>
				</>
			) : null}

			{rows.length > 0 ? (
				<>
					<SectionHead
						label="VOLUMES"
						meta={`${rows.length} unused · ${pickedRows.length ? `${pickedRows.length} picked` : "none picked"}`}
					/>
					<ul className="max-h-64 overflow-y-auto rounded-lg border border-border">
						{(showAll ? rows : rows.slice(0, VISIBLE_VOLUMES)).map((row) => {
							const checked = picked.includes(row.volume.id);
							return (
								<li key={row.volume.id} className="border-t border-border first:border-t-0">
									<label
										className={cn(
											"flex cursor-pointer items-center gap-2.5 px-3 py-2",
											checked && "bg-white/3",
										)}
									>
										<Checkbox
											aria-label={row.name}
											checked={checked}
											onCheckedChange={() =>
												setPicked((current) =>
													checked
														? current.filter((id) => id !== row.volume.id)
														: [...current, row.volume.id],
												)
											}
										/>
										<span className="flex min-w-0 flex-1 flex-col gap-px">
											<span className="truncate font-mono text-xs" title={row.volume.name}>
												{row.name}
											</span>
											<span className="truncate text-[11px] text-subtle">{row.kind}</span>
										</span>
										{backupState(row) ? (
											<span
												className={cn(
													"shrink-0 text-[11px]",
													row.backedUpAt ? "text-subtle" : "text-warning",
												)}
											>
												{backupState(row)}
											</span>
										) : null}
									</label>
								</li>
							);
						})}
						{!showAll && rows.length > VISIBLE_VOLUMES ? (
							<li className="border-t border-border px-3 py-2">
								<button
									type="button"
									className="rounded-sm text-xs text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
									onClick={() => setShowAll(true)}
								>
									{plural(rows.length - VISIBLE_VOLUMES, "more unused volume")}
								</button>
							</li>
						) : null}
					</ul>
					<VolumeNote canBackups={canBackups} loaded={history !== null} unprotected={unprotected} />
				</>
			) : null}

			<div className="flex flex-wrap items-center gap-2 pt-1">
				<p className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-subtle">
					<Info className="size-[13px] shrink-0" aria-hidden />
					{footnote}
				</p>
				<Button variant="ghost" onClick={onClose}>
					Cancel
				</Button>
				<Button
					variant="destructive"
					className="has-[>svg]:px-3.5"
					disabled={!imageMode && pickedRows.length === 0}
					onClick={confirm}
				>
					<Trash2 className="size-3.5" />
					{pickedRows.length === 0 && imageMode ? "Prune images" : "Clean up"}
				</Button>
			</div>
		</>
	);
}

function SectionHead({ label, meta }: { label: string; meta: string }) {
	return (
		<div className="flex items-center justify-between gap-2 text-[11px] text-subtle">
			<span className="font-semibold">{label}</span>
			<span>{meta}</span>
		</div>
	);
}

function ImageOption({
	label,
	meta,
	hint,
	checked,
	disabled,
	onSelect,
}: {
	label: string;
	meta: string;
	hint: string;
	checked: boolean;
	disabled?: boolean;
	onSelect: () => void;
}) {
	return (
		<label
			className={cn(
				"flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5",
				checked ? "border-primary bg-accent-soft" : "border-border",
				disabled && "cursor-default opacity-50",
			)}
		>
			<input
				type="radio"
				name="cleanup-images"
				className="peer sr-only"
				checked={checked}
				disabled={disabled}
				onChange={onSelect}
			/>
			<span
				aria-hidden
				className={cn(
					"size-4 shrink-0 rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
					checked
						? "bg-background outline-[5px] -outline-offset-[2.5px] outline-primary outline-solid peer-focus-visible:ring-offset-[3px] peer-focus-visible:ring-offset-background"
						: "border border-border bg-card",
				)}
			/>
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="flex items-center justify-between gap-2">
					<span className="text-[13px] font-medium">{label}</span>
					<span className="font-mono text-[11px] text-subtle">{meta}</span>
				</span>
				<span className="text-xs text-subtle">{hint}</span>
			</span>
		</label>
	);
}

function Hint({ children, tone }: { children: React.ReactNode; tone?: "warning" }) {
	return (
		<p
			className={cn(
				"rounded-lg border px-3 py-2.5 text-xs leading-[17px] wrap-anywhere text-muted-foreground",
				tone === "warning" ? "border-warning/20 bg-warning/6" : "border-border bg-background",
			)}
		>
			{children}
		</p>
	);
}

function VolumeNote({
	canBackups,
	loaded,
	unprotected,
}: {
	canBackups: boolean;
	loaded: boolean;
	unprotected: number;
}) {
	if (!canBackups || !loaded) {
		return (
			<Hint tone="warning">
				{canBackups
					? "Backup history couldn't be loaded. Check Backups before removing a volume."
					: "Backup state is unknown without backups.view. Check Backups before removing a volume."}
			</Hint>
		);
	}
	if (unprotected === 0) {
		return (
			<Hint>
				Volumes aren't pruned in bulk. Pick the ones to remove; Docker refuses any that is still in
				use.
			</Hint>
		);
	}
	return (
		<Hint tone="warning">
			{unprotected === 1
				? "1 of the volumes you picked has no backup. Its data is gone for good once it's removed."
				: `${unprotected} of the volumes you picked have no backup. Their data is gone for good once they're removed.`}
		</Hint>
	);
}

function stepName(step: CleanupStep): string {
	if (step.kind === "volume") return volumeDisplayName({ name: step.volume.name } as VolumeRecord);
	if (step.kind === "image") return `${step.image.name} on ${step.server.name}`;
	return step.all ? "All unused images" : "Dangling images";
}

function stepLabel(step: CleanupStep, kind: CleanupRun["kind"]): string {
	if (step.kind === "volume") {
		const name = stepName(step);
		if (step.state === "done") return `Removed volume ${name}`;
		if (step.state === "running") return `Removing volume ${name}`;
		return step.state === "failed" ? `Volume ${name}` : `Remove volume ${name}`;
	}
	if (step.kind === "image") return stepName(step);
	const target =
		kind === "prune"
			? `images on ${step.server.name}`
			: step.all
				? "all unused images"
				: "dangling images";
	if (step.state === "done") return `Pruned ${target}`;
	if (step.state === "running") return `Pruning ${target}`;
	if (step.state === "pending") return `Prune ${target}`;
	return kind === "prune" ? `Images on ${step.server.name}` : stepName(step);
}

function stepMeta(step: CleanupStep): string {
	if (step.state === "failed") return "kept";
	if (step.state !== "done") return "";
	return step.kind === "volume" ? "removed" : `freed ${formatBytes(step.reclaimed)}`;
}

const STEP_ICON = {
	done: { icon: CircleCheck, className: "text-primary" },
	running: { icon: LoaderCircle, className: "animate-spin text-muted-foreground" },
	failed: { icon: CircleX, className: "text-destructive" },
	pending: { icon: CircleDashed, className: "text-subtle" },
	cancelled: { icon: Ban, className: "text-subtle" },
};

function runServers(run: CleanupRun): string {
	const names = [...new Set(run.steps.map((step) => step.server.name))];
	return names.length === 1 ? (names[0] ?? "") : `${names.length} servers`;
}

function runTitle(run: CleanupRun): string {
	const subjects = { cleanup: "Cleanup", prune: "Prune", remove: "Removal" };
	if (!run.finished) {
		return run.kind === "cleanup"
			? `Cleaning up ${runServers(run)}`
			: `Pruning images on ${runServers(run)}`;
	}
	const subject = subjects[run.kind];
	const problems = run.steps.filter((step) => step.state === "failed").length;
	if (problems === 0) return `${subject} finished`;
	return `${subject} finished with ${problems === 1 ? "one problem" : `${problems} problems`}`;
}

function runDescription(run: CleanupRun): string {
	const total = run.steps.length;
	const settled = run.steps.filter(
		(step) => step.state === "done" || step.state === "failed",
	).length;
	if (!run.finished) {
		const order = {
			cleanup: "Images first, then each volume",
			prune: "One server at a time",
			remove: "One image at a time",
		}[run.kind];
		return `${order} · ${settled} of ${total} steps`;
	}
	const volumes = run.steps.filter((step) => step.kind === "volume");
	const problems = run.steps.filter((step) => step.state === "failed").length;
	return [
		runServers(run),
		run.steps.some((step) => step.kind !== "volume") ? `freed ${formatBytes(freedBytes(run))}` : "",
		volumes.length > 0
			? `${volumes.filter((step) => step.state === "done").length} of ${plural(volumes.length, "volume")} removed`
			: "",
		run.kind !== "cleanup" && problems > 0 ? `${problems} failed` : "",
	]
		.filter(Boolean)
		.join(" · ");
}

export function CleanupRunDialog({ runID }: { runID: string }) {
	const run = useCleanupStore((state) => state.runs[runID]);
	const close = useCleanupStore((state) => state.close);
	const forget = useCleanupStore((state) => state.forget);
	const retry = useCleanupStore((state) => state.retry);
	const navigate = useNavigate();

	if (!run) return null;
	if (run.kind === "remove") return <RemovalProgressDialog run={run} />;

	const failures = run.steps.filter((step) => step.state === "failed");
	const done = () => {
		close();
		forget(runID);
	};

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : close())}>
			<ResourceDialogContent>
				<ResourceDialogHeader
					icon={!run.finished ? LoaderCircle : failures.length ? TriangleAlert : CircleCheck}
					iconClassName={run.finished ? undefined : "animate-spin"}
					tone={!run.finished ? "neutral" : failures.length ? "warning" : "success"}
					title={runTitle(run)}
					description={runDescription(run)}
					onClose={close}
				/>

				<ul className="flex max-h-72 flex-col gap-2.5 overflow-y-auto">
					{run.steps.map((step) => {
						const { icon: Icon, className } = STEP_ICON[step.state];
						return (
							<li key={stepKey(step)} className="flex items-center gap-2.5">
								<span className="flex size-[15px] shrink-0 overflow-hidden">
									<Icon className={cn("size-[15px]", className)} aria-hidden />
								</span>
								<span className="min-w-0 flex-1 text-[13px] wrap-anywhere">
									{stepLabel(step, run.kind)}
								</span>
								<span className="shrink-0 font-mono text-xs text-subtle">{stepMeta(step)}</span>
							</li>
						);
					})}
				</ul>

				{!run.finished ? (
					<Hint>You can close this. The result lands in Activity › Events and in the toast.</Hint>
				) : null}

				{run.finished && failures.length > 0 ? (
					<div className="-ml-px flex max-h-32 flex-col gap-1.5 overflow-y-auto border-l-2 border-destructive bg-destructive/6 px-3 py-2.5">
						{failures.map((step) => (
							<p
								key={stepKey(step)}
								className="text-xs leading-[17px] wrap-anywhere text-muted-foreground"
							>
								{`${run.kind === "prune" ? step.server.name : stepName(step)}: ${step.error}`}
							</p>
						))}
					</div>
				) : null}

				<div className="flex justify-end gap-2 pt-1">
					{!run.finished ? (
						<Button key="running" variant="ghost" onClick={close}>
							Close
						</Button>
					) : (
						<>
							{run.kind === "cleanup" ? (
								<Button
									key="storage"
									variant="ghost"
									onClick={() => {
										const serverID = run.steps[0]?.server.id ?? runID;
										done();
										navigate(`/servers/${serverID}?tab=storage`);
									}}
								>
									Open Storage
								</Button>
							) : failures.length > 0 ? (
								<Button key="retry" variant="ghost" onClick={() => retry(runID)}>
									Retry failed
								</Button>
							) : null}
							<Button key="done" onClick={done}>
								Done
							</Button>
						</>
					)}
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
