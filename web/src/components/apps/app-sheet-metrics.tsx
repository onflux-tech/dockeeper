import { useState } from "react";
import { ChartColumn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { useHostAppMetrics } from "@/hooks/use-host-app-metrics";
import {
	bucketHostAppMetrics,
	totalRestartDeltas,
	type AppMetricBucket,
	type AppMetricRange,
} from "@/lib/apps";
import { formatBytes, formatUptime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { HostAppRecord } from "@/types/pocketbase";

const RANGES: AppMetricRange[] = ["1h", "24h", "7d"];

function AppMetricChart({
	title,
	summary,
	scaleLabel,
	buckets,
	range,
	amber,
}: {
	title: string;
	summary: string;
	scaleLabel: string;
	buckets: AppMetricBucket[];
	range: AppMetricRange;
	amber?: boolean;
}) {
	const [activeIndex, setActiveIndex] = useState<number | null>(null);
	const active = activeIndex !== null && activeIndex < buckets.length ? buckets[activeIndex] : null;
	const startLabel = range === "1h" ? "1h ago" : range === "7d" ? "7d ago" : "24h ago";
	const midLeft = range === "1h" ? "45m" : range === "7d" ? "5d" : "18h";
	const midCenter = range === "1h" ? "30m" : range === "7d" ? "3.5d" : "12h";
	const midRight = range === "1h" ? "15m" : range === "7d" ? "1.5d" : "6h";

	return (
		<div className="rounded-[10px] border border-border bg-card p-3.5">
			<div className="mb-2 flex items-center justify-between gap-2">
				<span className="text-xs font-medium text-foreground">{title}</span>
				<span className="font-mono text-xs text-muted-foreground">
					{active && active.hasData ? `${active.clock} · ${active.valueLabel}` : summary}
				</span>
			</div>
			<div className="flex gap-2">
				<div className="flex h-16 flex-col justify-between text-[10px] font-mono text-muted-foreground">
					<span>{scaleLabel}</span>
					<span>0</span>
				</div>
				<div
					className="flex h-16 flex-1 items-end gap-[3px]"
					onMouseLeave={() => setActiveIndex(null)}
				>
					{buckets.map((b, idx) => (
						<button
							key={idx}
							type="button"
							aria-label={`${title} ${b.clock}: ${b.valueLabel}`}
							onMouseEnter={() => setActiveIndex(idx)}
							onFocus={() => setActiveIndex(idx)}
							className="flex h-full flex-1 items-end focus:outline-none"
						>
							<div
								className={cn(
									"w-full rounded-[2px] transition-opacity",
									!b.hasData
										? "h-[2px] bg-secondary/40"
										: b.value <= 0
											? "h-[2px] bg-secondary"
											: amber
												? "bg-amber-400"
												: "bg-primary/80",
									activeIndex === idx && "ring-1 ring-foreground/60",
								)}
								style={b.hasData && b.value > 0 ? { height: `${b.height}px` } : undefined}
							/>
						</button>
					))}
				</div>
			</div>
			<div className="mt-1.5 flex justify-between pl-8 font-mono text-[10px] text-muted-foreground">
				<span>{startLabel}</span>
				<span>{midLeft}</span>
				<span>{midCenter}</span>
				<span>{midRight}</span>
				<span>now</span>
			</div>
		</div>
	);
}

export function AppSheetMetrics({ app }: { app: HostAppRecord }) {
	const [range, setRange] = useState<AppMetricRange>("24h");
	const metrics = useHostAppMetrics(app.server, app.source, app.name, range, true);

	const points = metrics.points;
	const cpuAvg =
		points.length > 0
			? points.reduce((sum, p) => sum + p.cpu_percent, 0) / points.length
			: app.cpu_percent;
	const cpuPeak = points.reduce((max, p) => Math.max(max, p.cpu_percent), app.cpu_percent);
	const memNow = points.length > 0 ? points[points.length - 1].mem_bytes : app.mem_bytes;
	const memPeak = points.reduce((max, p) => Math.max(max, p.mem_bytes), app.mem_bytes);
	const restartsTotal = points.length > 1 ? totalRestartDeltas(points) : app.restarts;

	const cpuChart = bucketHostAppMetrics(points, range, "cpu");
	const memChart = bucketHostAppMetrics(points, range, "memory");
	const restartChart = bucketHostAppMetrics(points, range, "restarts");

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
					{RANGES.map((r) => (
						<Button
							key={r}
							type="button"
							size="sm"
							variant={range === r ? "secondary" : "ghost"}
							className="h-7 px-2.5 text-xs"
							onClick={() => setRange(r)}
						>
							{r}
						</Button>
					))}
				</div>
				<span className="text-xs text-muted-foreground">
					Samples every 15 s · kept 7 days
					{metrics.truncated ? " · showing latest 2,000 samples" : ""}
				</span>
			</div>

			{metrics.isRestricted ? (
				<div className="rounded-[10px] border border-border bg-card p-6 text-center text-sm text-muted-foreground">
					App metrics history requires administrator access.
				</div>
			) : metrics.isPending ? (
				<QueryState variant="loading" title="Loading metrics" />
			) : metrics.isError ? (
				<QueryState
					variant="error"
					title="Couldn't load metrics"
					description="Failed to query host_app_metrics_raw."
					onRetry={() => void metrics.refetch()}
				/>
			) : points.length === 0 ? (
				<QueryState
					variant="empty"
					icon={ChartColumn}
					title="No metrics recorded for this range"
					description="Samples from host_app_metrics_raw will appear once the agent reports them."
				/>
			) : (
				<>
					<div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
						<div>
							<p className="text-xs text-muted-foreground">CPU avg</p>
							<p className="mt-1 font-mono text-xl font-semibold tabular-nums">
								{cpuAvg.toFixed(1)}%
							</p>
							<p className="text-[11px] text-muted-foreground">peak {cpuPeak.toFixed(1)}%</p>
						</div>
						<div>
							<p className="text-xs text-muted-foreground">Memory now</p>
							<p className="mt-1 font-mono text-xl font-semibold tabular-nums">
								{memNow > 0 ? formatBytes(memNow, 0) : "—"}
							</p>
							<p className="text-[11px] text-muted-foreground">
								peak {memPeak > 0 ? formatBytes(memPeak, 0) : "—"}
							</p>
						</div>
						<div>
							<p className="text-xs text-muted-foreground">Restarts</p>
							<p className="mt-1 font-mono text-xl font-semibold tabular-nums">{restartsTotal}</p>
							<p className="text-[11px] text-muted-foreground">last {range}</p>
						</div>
						<div>
							<p className="text-xs text-muted-foreground">Up since</p>
							<p className="mt-1 font-mono text-xl font-semibold tabular-nums">
								{app.uptime_seconds > 0 ? formatUptime(app.uptime_seconds) : "—"}
							</p>
							<p className="text-[11px] text-muted-foreground">current run</p>
						</div>
					</div>

					<div className="flex flex-col gap-3">
						<AppMetricChart
							title="CPU"
							summary={`avg ${cpuAvg.toFixed(1)}% · peak ${cpuPeak.toFixed(1)}%`}
							scaleLabel={`${cpuChart.scaleMax}%`}
							buckets={cpuChart.buckets}
							range={range}
						/>
						<AppMetricChart
							title="Memory"
							summary={`now ${memNow > 0 ? formatBytes(memNow, 0) : "—"} · peak ${memPeak > 0 ? formatBytes(memPeak, 0) : "—"}`}
							scaleLabel={formatBytes(memChart.scaleMax, 0)}
							buckets={memChart.buckets}
							range={range}
						/>
						<AppMetricChart
							title="Restarts per hour"
							summary={`${restartsTotal} in ${range}`}
							scaleLabel={`${restartChart.scaleMax}`}
							buckets={restartChart.buckets}
							range={range}
							amber={restartsTotal > 0}
						/>
					</div>
				</>
			)}
		</div>
	);
}
