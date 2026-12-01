import { useState } from "react";
import { ArrowDownUp, Cpu, HardDrive, MemoryStick } from "lucide-react";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import type { MetricPoint, TimeRange } from "@/hooks/use-server-metrics";
import { formatBytes } from "@/lib/format";
import { formatClock } from "@/lib/overview";
import { cn } from "@/lib/utils";
import type { ServerRecord } from "@/types/pocketbase";

const RANGES: TimeRange[] = ["1h", "6h", "24h", "7d"];
const MAX_BARS = 48;
const BAR_MAX_PX = 56;

interface ServerChartsProps {
	server: ServerRecord;
	metrics: MetricPoint[];
	range: TimeRange;
	onRangeChange: (range: TimeRange) => void;
	isPending: boolean;
	isError: boolean;
	onRetry: () => void;
	midLabel?: string;
}

interface MetricBucket {
	height: number;
	valueLabel: string;
	clock: string;
}

function buildBuckets(
	metrics: MetricPoint[],
	valueFn: (point: MetricPoint) => number,
	scaleMax: number,
	formatValue: (value: number) => string,
): MetricBucket[] {
	if (metrics.length === 0) return [];
	const max = scaleMax > 0 ? scaleMax : 1;
	const points: { value: number; timestamp: string }[] = [];

	if (metrics.length <= MAX_BARS) {
		for (const point of metrics) {
			points.push({
				value: Math.max(0, valueFn(point)),
				timestamp: point.timestamp || "",
			});
		}
	} else {
		const step = metrics.length / MAX_BARS;
		for (let i = 0; i < MAX_BARS; i++) {
			const start = Math.floor(i * step);
			const end = Math.min(metrics.length, Math.floor((i + 1) * step));
			let peak = -1;
			let peakTimestamp = metrics[start]?.timestamp || "";
			for (let j = start; j < end; j++) {
				const candidate = Math.max(0, valueFn(metrics[j]));
				if (candidate > peak) {
					peak = candidate;
					peakTimestamp = metrics[j]?.timestamp || "";
				}
			}
			const safePeak = Math.max(0, peak);
			points.push({ value: safePeak, timestamp: peakTimestamp });
		}
	}

	return points.map((point) => ({
		height: Math.max(2, Math.min(BAR_MAX_PX, Math.round((point.value / max) * BAR_MAX_PX))),
		valueLabel: formatValue(point.value),
		clock: point.timestamp ? formatClock(point.timestamp) : "",
	}));
}

function formatRate(bytesPerSecond: number): string {
	return `${formatBytes(Math.max(0, bytesPerSecond))}/s`;
}

function MetricCard({
	icon: Icon,
	title,
	subtitle,
	value,
	buckets,
	range,
	midAxis,
}: {
	icon: typeof Cpu;
	title: string;
	subtitle: string;
	value: string;
	buckets: MetricBucket[];
	range: TimeRange;
	midAxis: string;
}) {
	const [activeIndex, setActiveIndex] = useState<number | null>(null);
	const safeActiveIndex = activeIndex !== null && activeIndex < buckets.length ? activeIndex : null;
	const activeBucket = safeActiveIndex !== null ? buckets[safeActiveIndex] : null;
	const emptySlots = Math.max(0, MAX_BARS - buckets.length);

	return (
		<div className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-4">
			<div className="flex flex-col gap-1">
				<div className="flex items-start justify-between gap-2">
					<div className="flex items-center gap-1.5">
						<Icon className="size-3.5 shrink-0 text-subtle" aria-hidden />
						<span className="text-[13px] leading-[normal] font-medium text-muted-foreground">
							{title}
						</span>
					</div>
					<span className="shrink-0 font-mono text-[20px] leading-[normal] font-semibold">
						{activeBucket ? activeBucket.valueLabel : value}
					</span>
				</div>
				<span className="break-words font-mono text-[11px] leading-[normal] text-subtle">
					{subtitle}
				</span>
			</div>

			<div
				className="flex h-[56px] w-full items-end gap-[2px]"
				onMouseLeave={() => setActiveIndex(null)}
			>
				{Array.from({ length: emptySlots }).map((_, index) => (
					<div
						key={`empty-${index}`}
						data-slot="metric-bar-empty"
						className="flex h-full flex-1 items-end"
					>
						<div className="h-[2px] w-full rounded-[1px] bg-primary/15" />
					</div>
				))}
				{buckets.map((bucket, index) => {
					const label = bucket.clock ? `${bucket.clock} · ${bucket.valueLabel}` : bucket.valueLabel;
					const isActive = safeActiveIndex === index;
					return (
						<div
							key={index}
							data-slot="metric-bar"
							data-active={isActive ? "true" : undefined}
							title={label}
							aria-label={label}
							onMouseEnter={() => setActiveIndex(index)}
							className="flex h-full flex-1 cursor-crosshair items-end"
						>
							<div
								className={cn(
									"w-full rounded-[1px] transition-colors",
									isActive
										? "bg-primary"
										: safeActiveIndex !== null
											? "bg-primary/25"
											: "bg-primary/40",
								)}
								style={{ height: `${bucket.height}px` }}
							/>
						</div>
					);
				})}
			</div>

			<div className="flex w-full items-center justify-between text-[11px] leading-[normal] text-subtle">
				<span>{range} ago</span>
				{activeBucket?.clock ? (
					<span className="font-mono text-foreground">{activeBucket.clock}</span>
				) : (
					<span>{midAxis}</span>
				)}
				<span>now</span>
			</div>
		</div>
	);
}

export function ServerCharts({
	server,
	metrics,
	range,
	onRangeChange,
	isPending,
	isError,
	onRetry,
	midLabel,
}: ServerChartsProps) {
	const latest = metrics[metrics.length - 1];
	const midPoint = metrics[Math.floor(metrics.length / 2)];
	const midAxis = midLabel || (midPoint?.timestamp ? formatClock(midPoint.timestamp) : "") || "mid";

	const cpuVal = latest?.cpu_percent ?? server.current_cpu ?? 0;
	const cpuLoads =
		latest && ((latest.load_1m ?? 0) > 0 || (latest.load_5m ?? 0) > 0 || (latest.load_15m ?? 0) > 0)
			? `load ${(latest.load_1m ?? 0).toFixed(2)} ${(latest.load_5m ?? 0).toFixed(2)} ${(latest.load_15m ?? 0).toFixed(2)}`
			: "";
	const cpuSub =
		[server.cpu_cores > 0 ? `${server.cpu_cores} cores` : "", cpuLoads]
			.filter(Boolean)
			.join(" · ") || "scale 0–100%";

	const memPercent = latest?.mem_percent ?? server.current_ram ?? 0;
	const memTotal = latest?.mem_total || server.mem_total || 0;
	const memUsed = latest?.mem_used || (memTotal > 0 ? (memTotal * memPercent) / 100 : 0);
	const swapPct =
		latest && latest.swap_total > 0 ? Math.round((latest.swap_used / latest.swap_total) * 100) : 0;
	const memSub =
		memTotal > 0
			? `${formatBytes(memUsed)} of ${formatBytes(memTotal)} · swap ${swapPct}% · scale 0–100%`
			: `swap ${swapPct}% · scale 0–100%`;

	const netTotals = metrics.map((point) => (point.net_rx || 0) + (point.net_tx || 0));
	const netPeak = netTotals.length > 0 ? Math.max(...netTotals) : 0;
	const netRx = latest?.net_rx ?? 0;
	const netTx = latest?.net_tx ?? 0;

	const diskTotals = metrics.map((point) => (point.disk_io_read || 0) + (point.disk_io_write || 0));
	const diskPeak = diskTotals.length > 0 ? Math.max(...diskTotals) : 0;
	const diskRead = latest?.disk_io_read ?? 0;
	const diskWrite = latest?.disk_io_write ?? 0;

	return (
		<section className="flex w-full flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-[15px] leading-[normal] font-semibold">Resources</h2>
				<div
					role="group"
					aria-label="Time range"
					className="flex items-center gap-[2px] rounded-[8px] border border-border bg-card p-[2px]"
				>
					{RANGES.map((item) => (
						<button
							key={item}
							type="button"
							aria-pressed={range === item}
							onClick={() => onRangeChange(item)}
							className={cn(
								"h-[26px] rounded-[6px] px-2.5 text-[12px] leading-[normal] font-medium",
								range === item
									? "bg-secondary text-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{item}
						</button>
					))}
				</div>
			</div>

			{isPending && metrics.length === 0 ? (
				<QueryState variant="loading" title="Loading resource metrics" framed>
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						{Array.from({ length: 4 }).map((_, index) => (
							<div
								key={index}
								className="flex flex-col gap-3 rounded-[10px] border border-border bg-card p-4"
							>
								<div className="flex items-start justify-between">
									<div className="flex flex-col gap-1.5">
										<Skeleton className="h-3.5 w-20" />
										<Skeleton className="h-3 w-36" />
									</div>
									<Skeleton className="h-6 w-14" />
								</div>
								<Skeleton className="h-[56px] w-full" />
								<div className="flex justify-between">
									<Skeleton className="h-3 w-10" />
									<Skeleton className="h-3 w-16" />
									<Skeleton className="h-3 w-8" />
								</div>
							</div>
						))}
					</div>
				</QueryState>
			) : isError && metrics.length === 0 ? (
				<QueryState
					variant="error"
					title="Couldn't load metrics"
					description="The metric series for this range didn't answer."
					onRetry={onRetry}
					framed
				/>
			) : metrics.length === 0 ? (
				<QueryState
					variant="empty"
					title="No metrics yet"
					description="Samples appear here once the agent reports."
					framed
				/>
			) : (
				<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<MetricCard
						icon={Cpu}
						title="CPU"
						subtitle={cpuSub}
						value={`${cpuVal.toFixed(1)}%`}
						buckets={buildBuckets(
							metrics,
							(point) => point.cpu_percent || 0,
							100,
							(val) => `${val.toFixed(1)}%`,
						)}
						range={range}
						midAxis={midAxis}
					/>
					<MetricCard
						icon={MemoryStick}
						title="Memory"
						subtitle={memSub}
						value={`${memPercent.toFixed(1)}%`}
						buckets={buildBuckets(
							metrics,
							(point) => point.mem_percent || 0,
							100,
							(val) => `${val.toFixed(1)}%`,
						)}
						range={range}
						midAxis={midAxis}
					/>
					<MetricCard
						icon={ArrowDownUp}
						title="Network"
						subtitle={`↓ ${formatRate(netRx)} ↑ ${formatRate(netTx)} · peak ${formatRate(netPeak)}`}
						value={formatRate(netRx + netTx)}
						buckets={buildBuckets(
							metrics,
							(point) => (point.net_rx || 0) + (point.net_tx || 0),
							netPeak,
							formatRate,
						)}
						range={range}
						midAxis={midAxis}
					/>
					<MetricCard
						icon={HardDrive}
						title="Disk I/O"
						subtitle={`read ${formatRate(diskRead)} · write ${formatRate(diskWrite)}`}
						value={formatRate(diskRead + diskWrite)}
						buckets={buildBuckets(
							metrics,
							(point) => (point.disk_io_read || 0) + (point.disk_io_write || 0),
							diskPeak,
							formatRate,
						)}
						range={range}
						midAxis={midAxis}
					/>
				</div>
			)}
		</section>
	);
}
