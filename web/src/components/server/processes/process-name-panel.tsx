import { useState } from "react";
import { compactBytes } from "@/lib/format";
import { topByName, type ProcessGroup, type ProcessMetric } from "@/lib/process-view";
import { cn } from "@/lib/utils";
import type { HostProcessRecord } from "@/types/pocketbase";

const METRICS: { key: ProcessMetric; label: string }[] = [
	{ key: "memory", label: "Memory" },
	{ key: "cpu", label: "CPU avg" },
];

export function ProcessNamePanel({
	processes,
	hostMemory,
	onPick,
}: {
	processes: HostProcessRecord[];
	hostMemory: number;
	onPick: (name: string) => void;
}) {
	const [metric, setMetric] = useState<ProcessMetric>("memory");
	const groups = topByName(processes, metric);
	const peak = Math.max(...groups.map((group) => group.value), 0);
	const notes = [
		["Top 50 by CPU", "The agent sends the 50 busiest processes every 15 s."],
		["CPU avg", "Average since the process started, per core. Can pass 100%."],
		[
			"Memory",
			hostMemory > 0
				? `Resident set size, as a share of the host's ${compactBytes(hostMemory)}.`
				: "Resident set size.",
		],
		[
			"App",
			"The owning systemd unit, PM2 app or port-bound process. Container processes usually have none.",
		],
		["Actions", "Restart runs on the owning systemd or PM2 app."],
	];

	return (
		<aside className="flex w-full shrink-0 flex-col gap-5 leading-[normal] xl:w-72">
			<section
				aria-label="By process name"
				className="flex flex-col gap-3 rounded-[10px] border border-border bg-card px-[15px] pt-[15px] pb-3.5"
			>
				<div className="flex items-center justify-between gap-2">
					<h2 className="text-sm font-semibold">By process name</h2>
					<div className="flex gap-0.5 rounded-[7px] border border-border bg-background p-0.5">
						{METRICS.map((item) => (
							<button
								key={item.key}
								type="button"
								aria-pressed={metric === item.key}
								className={cn(
									"h-[22px] rounded-[5px] px-[7px] text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
									metric === item.key ? "bg-secondary text-foreground" : "text-muted-foreground",
								)}
								onClick={() => setMetric(item.key)}
							>
								{item.label}
							</button>
						))}
					</div>
				</div>
				<p className="text-xs text-subtle">
					Sum of {metric === "memory" ? "RSS" : "CPU avg"} across these {processes.length}{" "}
					processes. Click a name to filter.
				</p>
				<ul className="flex flex-col gap-2">
					{groups.map((group) => (
						<li key={group.other ? "other" : group.name}>
							<Bar group={group} metric={metric} peak={peak} onPick={onPick} />
						</li>
					))}
				</ul>
			</section>
			<section className="flex flex-col gap-2.5 px-1">
				<h2 className="text-[13px] font-semibold">Reading this list</h2>
				<dl className="flex flex-col gap-2.5">
					{notes.map(([term, definition]) => (
						<div key={term} className="flex flex-col gap-[3px] text-xs">
							<dt className="font-medium text-muted-foreground">{term}</dt>
							<dd className="text-subtle">{definition}</dd>
						</div>
					))}
				</dl>
			</section>
		</aside>
	);
}

function Bar({
	group,
	metric,
	peak,
	onPick,
}: {
	group: ProcessGroup;
	metric: ProcessMetric;
	peak: number;
	onPick: (name: string) => void;
}) {
	const body = (
		<>
			<span className="flex items-center gap-1.5">
				<span
					className={cn(
						"min-w-0 truncate text-[13px] font-medium",
						group.other && "text-muted-foreground",
					)}
					title={group.name}
				>
					{group.name}
				</span>
				<span className="shrink-0 font-mono text-[11px] text-subtle">×{group.count}</span>
				<span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
					{metric === "memory" ? compactBytes(group.value) : `${group.value.toFixed(1)}%`}
				</span>
			</span>
			<span
				className={cn("block h-1.5 rounded-r-[3px]", group.other ? "bg-subtle" : "bg-primary")}
				style={{ width: `${peak > 0 ? Math.max(1, (group.value / peak) * 100) : 0}%` }}
				aria-hidden
			/>
		</>
	);
	const layout = "flex w-full flex-col gap-1.5 text-left";
	if (group.other) return <div className={layout}>{body}</div>;
	return (
		<button
			type="button"
			className={cn(layout, "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring")}
			onClick={() => onPick(group.name)}
		>
			{body}
		</button>
	);
}
