import { Sparkles } from "lucide-react";
import type { ServerDisk, DiskRate } from "@/hooks/use-server-resources";
import { formatBytes, plural } from "@/lib/format";
import { pickPartitions } from "@/lib/storage-view";
import { cn } from "@/lib/utils";
import type { DiskPartition } from "@/types/pocketbase";

export interface UnusedSummary {
	count: number;
	size: number;
	volumes: number;
}

const MB = 1024 ** 2;
const BARS = 60;

function capacity(bytes: number): string {
	return formatBytes(bytes, bytes >= 1024 ** 4 ? 1 : 0);
}

function megabytes(bytes: number): string {
	return (bytes / MB).toFixed(1);
}

const SEGMENT = "flex min-w-0 flex-col gap-2 px-4 py-3.5";

function Head({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex items-center gap-1.5">
			<span className="truncate text-xs font-medium text-muted-foreground" title={label}>
				{label}
			</span>
			<span className="ml-auto shrink-0 font-mono text-[13px] font-semibold">{value}</span>
		</div>
	);
}

function Partition({ partition }: { partition: DiskPartition }) {
	const percent = Math.round(
		partition.percent || (partition.total > 0 ? (partition.used / partition.total) * 100 : 0),
	);
	const device = partition.device.replace(/^\/dev\//, "");
	const sub = `${capacity(partition.used)} of ${capacity(partition.total)} · ${capacity(partition.available)} free · ${[partition.fstype, device].filter(Boolean).join(" ")}`;

	return (
		<div className={cn(SEGMENT, "xl:w-[300px]")}>
			<Head label={`Disk ${partition.mountpoint}`} value={`${percent}%`} />
			<span className="block h-2 overflow-hidden rounded-[4px] bg-secondary">
				<span
					className="block h-full rounded-r-[4px] bg-primary"
					style={{ width: `${Math.min(100, percent)}%` }}
				/>
			</span>
			<span className="truncate text-[11px] text-subtle" title={sub}>
				{sub}
			</span>
		</div>
	);
}

function Message({ children, onRetry }: { children: string; onRetry?: () => void }) {
	return (
		<div className={cn(SEGMENT, "justify-center xl:flex-1")}>
			<span className="text-xs text-subtle">{children}</span>
			{onRetry ? (
				<button
					type="button"
					className="self-start rounded-sm text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={onRetry}
				>
					Retry
				</button>
			) : null}
		</div>
	);
}

function Throughput({ io }: { io: DiskRate[] }) {
	const samples = io.slice(-BARS);
	const latest = samples.at(-1);
	if (!latest) return <Message>No samples in the last 60 min</Message>;
	const total = (rate: DiskRate) => rate.read_bytes_per_sec + rate.write_bytes_per_sec;
	const peak = Math.max(...samples.map(total), 1);

	return (
		<div className={cn(SEGMENT, "xl:min-w-[200px] xl:flex-1")}>
			<Head label="Disk I/O" value={`${megabytes(total(latest))} MB/s`} />
			<div className="flex h-6 items-end gap-px overflow-hidden" aria-hidden>
				{samples.map((sample, index) => (
					<span
						key={sample.at}
						className={cn(
							"max-w-0.5 min-w-px flex-1",
							index === samples.length - 1 ? "bg-primary" : "bg-primary/40",
						)}
						style={{ height: `${Math.max(2, Math.round((total(sample) / peak) * 24))}px` }}
					/>
				))}
			</div>
			<span className="text-[11px] text-subtle">
				read {megabytes(latest.read_bytes_per_sec)} · write {megabytes(latest.write_bytes_per_sec)}{" "}
				MB/s · last 60 min
			</span>
		</div>
	);
}

export function DiskStrip({
	disk,
	unused,
	failed = false,
	onRetry,
	onReview,
}: {
	disk: ServerDisk | undefined;
	unused: UnusedSummary | null;
	failed?: boolean;
	onRetry?: () => void;
	onReview?: () => void;
}) {
	const partitions = pickPartitions(disk?.partitions ?? []);
	const io = disk?.io ?? [];
	const blank = partitions.length === 0 && io.length === 0;
	if (blank && !unused && !failed && !disk) return null;

	return (
		<section
			aria-label="Disk usage"
			className="grid gap-px overflow-hidden rounded-[10px] border border-border bg-border leading-[normal] *:bg-card md:grid-cols-2 md:[&>*:last-child:nth-child(odd)]:col-span-2 xl:flex"
		>
			{failed ? (
				<Message onRetry={onRetry}>Couldn't load disk usage</Message>
			) : blank ? (
				<Message>{disk ? "No disk samples in the last hour" : "Loading disk usage"}</Message>
			) : (
				<>
					{partitions.map((partition) => (
						<Partition key={partition.mountpoint} partition={partition} />
					))}
					<Throughput io={io} />
				</>
			)}
			{unused ? (
				<div className={cn(SEGMENT, "xl:ml-auto xl:w-[235px]")}>
					<Head label="Unused images" value={formatBytes(unused.size)} />
					<span className="text-[11px] text-subtle">
						{plural(unused.count, "image")}
						{unused.volumes > 0 ? ` · plus ${plural(unused.volumes, "unused volume")}` : ""}
					</span>
					{onReview ? (
						<button
							type="button"
							className="flex items-center gap-1 self-start rounded-sm text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
							onClick={onReview}
						>
							<Sparkles className="size-3" aria-hidden />
							Review cleanup
						</button>
					) : null}
				</div>
			) : null}
		</section>
	);
}
