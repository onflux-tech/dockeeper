import { useState } from "react";
import {
	Box,
	ChevronDown,
	CircleCheck,
	CircleDashed,
	CircleX,
	HardDrive,
	Info,
	Plus,
	RotateCw,
	ScanSearch,
	Search,
	Trash2,
	TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { containerName } from "@/lib/container-view";
import { agoLabel, formatBytes } from "@/lib/format";
import {
	isAnonymousVolume,
	scheduleLabel,
	volumeDisplayName,
	volumeSizeLabel,
	volumeSubtitle,
	type VolumeBackup,
	type VolumeRow,
} from "@/lib/storage-view";
import { cn } from "@/lib/utils";
import { PanelError } from "./panel-error";

const PREVIEW = 10;
const SEGMENTS = [
	{ key: "all", label: "All" },
	{ key: "used", label: "In use" },
	{ key: "unused", label: "Unused" },
] as const;
const ROW_BUTTON = "size-7 shrink-0 rounded-md bg-card p-0";
const REVEAL =
	"opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100";
const COLUMNS =
	"grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(200px,1fr)_minmax(0,196px)_minmax(0,236px)_76px] md:[@media(hover:none)]:grid-cols-[minmax(200px,1fr)_minmax(0,196px)_minmax(0,236px)_100px]";
const RETRY_OVERLAY =
	"[@media(hover:hover)]:absolute [@media(hover:hover)]:right-full [@media(hover:hover)]:rounded-md [@media(hover:hover)]:bg-secondary [@media(hover:hover)]:pr-1 [@media(hover:hover)]:pl-2";

type Segment = (typeof SEGMENTS)[number]["key"];

interface VolumesPanelProps {
	rows: VolumeRow[];
	stale?: boolean;
	error?: string | null;
	notice?: string;
	onRetry?: () => void;
	onNewVolume?: () => void;
	onAddBackup?: (volume: string) => void;
	onRetryBackup?: (policyID: string) => void;
	onInspect?: (row: VolumeRow) => void;
	onRemove?: (row: VolumeRow) => void;
}

function inSegment(row: VolumeRow, segment: Segment): boolean {
	return segment === "all" || (segment === "used") === row.used;
}

export function VolumesPanel({
	rows,
	stale = false,
	error,
	notice,
	onRetry,
	onNewVolume,
	...actions
}: VolumesPanelProps) {
	const [segment, setSegment] = useState<Segment>("all");
	const [query, setQuery] = useState("");
	const [showAll, setShowAll] = useState(false);

	const needle = query.trim().toLowerCase();
	const matching = rows.filter(
		(row) => inSegment(row, segment) && (!needle || row.volume.name.toLowerCase().includes(needle)),
	);
	const visible = showAll ? matching : matching.slice(0, PREVIEW);
	return (
		<section
			aria-label="Volumes"
			className="flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-border bg-card leading-[normal]"
		>
			<div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5">
				<h2 className="text-sm font-semibold">Volumes</h2>
				<div className="flex gap-0.5 rounded-lg border border-border bg-background p-0.5">
					{SEGMENTS.map((item) => (
						<button
							key={item.key}
							type="button"
							aria-pressed={segment === item.key}
							className={cn(
								"flex h-6 items-center gap-1.5 rounded-md px-[9px] text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
								segment === item.key ? "bg-secondary text-foreground" : "text-muted-foreground",
							)}
							onClick={() => setSegment(item.key)}
						>
							{item.label}
							{error ? null : (
								<>
									{" "}
									<span className="font-mono text-[11px] font-normal text-subtle">
										{rows.filter((row) => inSegment(row, item.key)).length}
									</span>
								</>
							)}
						</button>
					))}
				</div>
				<span className="flex-1" />
				<div className="relative w-full sm:w-[200px]">
					<Search
						className="absolute top-1/2 left-2.5 size-[13px] -translate-y-1/2 text-subtle"
						aria-hidden
					/>
					<Input
						aria-label="Filter volumes"
						placeholder="Filter volumes"
						className="h-[30px] bg-background pl-[31px] text-xs md:text-xs"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
				</div>
				{onNewVolume ? (
					<Button
						variant="outline"
						className="h-[30px] gap-[5px] px-2.5 text-xs has-[>svg]:px-2.5"
						onClick={onNewVolume}
					>
						<Plus className="size-[13px]" />
						New volume
					</Button>
				) : null}
			</div>

			{notice ? (
				<div
					role="status"
					className="flex items-center gap-2 border-t border-border px-4 py-2.5 text-xs text-muted-foreground"
				>
					<TriangleAlert className="size-[13px] shrink-0 text-warning" aria-hidden />
					<span className="min-w-0 flex-1">{notice}</span>
					{onRetry ? (
						<button
							type="button"
							className="rounded-sm font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
							onClick={onRetry}
						>
							Retry
						</button>
					) : null}
				</div>
			) : null}

			<div
				className={cn(
					"hidden h-[33.5px] items-center gap-3 border-t border-border bg-background px-4 text-xs font-medium text-subtle md:grid",
					COLUMNS,
				)}
			>
				<span>Volume</span>
				<span>Used by</span>
				<span>Backup</span>
				<span className="w-[76px]" />
			</div>

			{error ? (
				<PanelError title="Couldn't load volumes" message={error} onRetry={onRetry} />
			) : visible.length === 0 ? (
				<p className="border-t border-border px-4 py-6 text-center text-xs text-subtle">
					{rows.length === 0 ? "No volumes yet" : "No volumes match"}
				</p>
			) : (
				<ul className={cn(stale && "opacity-55")}>
					{visible.map((row) => (
						<VolumeItem key={row.volume.id} row={row} {...actions} />
					))}
				</ul>
			)}

			<div className="flex min-h-[39.5px] flex-wrap items-center gap-3 border-t border-border px-4 py-2 text-xs">
				<Info className="size-[13px] shrink-0 text-subtle" aria-hidden />
				<span className="min-w-0 flex-1 text-subtle">
					Sizes cover local volumes only. Backup sizes come from the last successful run.
				</span>
				{!showAll && matching.length > PREVIEW ? (
					<button
						type="button"
						className="flex items-center gap-1 rounded-sm font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
						onClick={() => setShowAll(true)}
					>
						Show all {matching.length}
						<ChevronDown className="size-[13px]" aria-hidden />
					</button>
				) : null}
			</div>
		</section>
	);
}

function VolumeItem({
	row,
	onAddBackup,
	onRetryBackup,
	onInspect,
	onRemove,
}: Pick<VolumesPanelProps, "onAddBackup" | "onRetryBackup" | "onInspect" | "onRemove"> & {
	row: VolumeRow;
}) {
	const name = volumeDisplayName(row.volume);
	const size = volumeSizeLabel(row.volume);
	const retryPolicy = row.backup.kind === "failed" && onRetryBackup ? row.backup.policy.id : null;
	const reveal = (
		<span className={cn("flex gap-1", REVEAL, retryPolicy && RETRY_OVERLAY)}>
			{onInspect ? (
				<Button
					variant="outline"
					className={ROW_BUTTON}
					aria-label={`Inspect ${name}`}
					onClick={() => onInspect(row)}
				>
					<ScanSearch className="size-3.5" />
				</Button>
			) : null}
			{!row.used && onRemove ? (
				<Button
					variant="outline"
					className={cn(ROW_BUTTON, "text-destructive")}
					aria-label={`Remove ${name}`}
					onClick={() => onRemove(row)}
				>
					<Trash2 className="size-3.5" />
				</Button>
			) : null}
		</span>
	);

	return (
		<li
			className={cn(
				"group grid min-h-[47.5px] items-center gap-x-3 gap-y-1 border-t border-border px-4 py-1.5 hover:bg-secondary md:py-0",
				COLUMNS,
			)}
		>
			<span className="flex min-w-0 items-center gap-2.5">
				<span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-border bg-secondary">
					<HardDrive className="size-3.5 text-muted-foreground" aria-hidden />
				</span>
				<span className="flex min-w-0 flex-col gap-0.5">
					<span
						className={cn(
							"truncate text-[13px] font-medium",
							isAnonymousVolume(row.volume) && "font-mono",
						)}
						title={row.volume.name}
					>
						{name}
					</span>
					<span className="flex min-w-0 gap-1 text-[11px] text-subtle">
						<span className="truncate">{volumeSubtitle(row.volume)}</span>
						{size ? <span className="shrink-0">· {size}</span> : null}
					</span>
				</span>
			</span>
			<span className="col-start-1 flex min-w-0 items-center gap-1.5 md:col-start-auto">
				<UsedBy row={row} />
			</span>
			<span className="col-start-1 flex min-w-0 items-center gap-2 md:col-start-auto">
				<BackupCell
					backup={row.backup}
					onAdd={onAddBackup ? () => onAddBackup(row.volume.name) : undefined}
				/>
			</span>
			<span className="col-start-2 row-start-1 flex min-w-[76px] items-center justify-end gap-1 md:col-start-auto md:row-start-auto">
				{retryPolicy ? (
					<span className="relative flex gap-1">
						{reveal}
						<Button
							variant="outline"
							className="h-7 gap-[5px] rounded-md bg-card px-2 text-xs has-[>svg]:px-2"
							onClick={() => onRetryBackup?.(retryPolicy)}
						>
							<RotateCw className="size-3" />
							Retry
						</Button>
					</span>
				) : (
					reveal
				)}
			</span>
		</li>
	);
}

function UsedBy({ row }: { row: VolumeRow }) {
	if (!row.used) {
		return (
			<span className="flex items-center gap-1 rounded-md border border-border px-[7px] py-0.5 text-[11px] font-medium text-muted-foreground">
				<CircleDashed className="size-[11px]" aria-hidden />
				Unused
			</span>
		);
	}
	const [first] = row.users;
	if (!first) return <span className="text-xs text-muted-foreground">In use</span>;
	const label = containerName(first);
	return (
		<>
			<Box className="size-3 shrink-0 text-subtle" aria-hidden />
			<span className="truncate text-xs font-medium" title={label}>
				{label}
			</span>
			{!row.running ? (
				<span className="shrink-0 text-[11px] text-subtle">{first.status}</span>
			) : row.users.length > 1 ? (
				<span className="shrink-0 font-mono text-[11px] text-subtle">+{row.users.length - 1}</span>
			) : null}
		</>
	);
}

function BackupCell({ backup, onAdd }: { backup: VolumeBackup; onAdd?: () => void }) {
	if (backup.kind === "failed") {
		const detail = [scheduleLabel(backup.schedule).toLowerCase(), backup.error]
			.filter(Boolean)
			.join(" · ");
		return (
			<>
				<CircleX className="size-[13px] shrink-0 text-destructive" aria-hidden />
				<span className="flex min-w-0 flex-col gap-0.5">
					<span className="text-xs font-medium">Failed {agoLabel(backup.at)}</span>
					<span className="truncate text-[11px] text-subtle" title={detail}>
						{detail}
					</span>
				</span>
			</>
		);
	}
	if (backup.kind === "scheduled") {
		return (
			<>
				<CircleCheck className="size-[13px] shrink-0 text-primary" aria-hidden />
				<span className="flex min-w-0 flex-col gap-0.5">
					<span className="truncate text-xs text-muted-foreground">
						{scheduleLabel(backup.schedule)}
					</span>
					<span className="truncate text-[11px] text-subtle">
						{backup.lastAt
							? `last ${formatBytes(backup.lastSize)} · ${agoLabel(backup.lastAt)}`
							: backup.unknownHistory
								? "history unavailable"
								: "no run yet"}
					</span>
				</span>
			</>
		);
	}
	if (backup.kind === "add" && onAdd) {
		return (
			<button
				type="button"
				className="flex items-center gap-2 rounded-sm text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
				onClick={onAdd}
			>
				<Plus className="size-3" aria-hidden />
				Add backup
			</button>
		);
	}
	return (
		<span
			className="text-xs text-subtle"
			title={backup.kind === "unknown" ? backup.reason : undefined}
		>
			—
		</span>
	);
}
