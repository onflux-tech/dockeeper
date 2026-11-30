import { Archive, CalendarClock, CalendarPlus, Moon, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { formatClock, groupUpNextItems, type SourceFailure, type UpNextItem } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { OverviewPanel } from "./overview-panel";

interface UpNextProps {
	items: UpNextItem[];
	pending: boolean;
	error: boolean;
	failures: SourceFailure[];
	invalidSchedules: number;
	canManageBackups: boolean;
	onBackupNow: (policyId: string) => void;
	backupPending: boolean;
	onRetry: () => void;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const markerOutline = {
	outlineWidth: "1.5px",
	outlineStyle: "solid",
	outlineOffset: "-0.75px",
} as const;

function clampPercent(value: number): number {
	return Math.min(100, Math.max(0, value));
}

export function UpNext({
	items,
	pending,
	error,
	failures,
	invalidSchedules,
	canManageBackups,
	onBackupNow,
	backupPending,
	onRetry,
}: UpNextProps) {
	const now = new Date();
	const groups = groupUpNextItems(items, now);
	const firstBackup = items.find((item) => item.kind === "backup");
	const withinDay = items.filter((item) => item.at.getTime() <= now.getTime() + DAY);
	const laterThisWeek = items.length - withinDay.length;
	const rulerTicks = [0, 8, 16]
		.map((hour) => {
			const date = new Date(now);
			date.setHours(hour, 0, 0, 0);
			if (date.getTime() <= now.getTime()) date.setDate(date.getDate() + 1);
			return date;
		})
		.filter((date) => date.getTime() <= now.getTime() + DAY)
		.sort((a, b) => a.getTime() - b.getTime())
		.map((date) => ({
			label: formatClock(date),
			percent: clampPercent(((date.getTime() - now.getTime()) / DAY) * 100),
		}));
	const windows = withinDay.flatMap((item) => {
		if (item.kind !== "blackout" || !item.endAt) return [];
		const left = clampPercent(((item.at.getTime() - now.getTime()) / DAY) * 100);
		const right = clampPercent(((item.endAt.getTime() - now.getTime()) / DAY) * 100);
		return [{ id: item.id, left, width: Math.max(2, right - left) }];
	});
	const marks = withinDay
		.filter((item) => item.kind === "backup")
		.map((item) => ({
			id: item.id,
			title: item.title,
			failed: item.failed,
			percent: clampPercent(((item.at.getTime() - now.getTime()) / DAY) * 100),
		}));

	const whenFor = (item: UpNextItem) => {
		const isToday = item.at.toDateString() === now.toDateString();
		if (isToday) {
			return { primary: item.eta.replace(/\s+/g, ""), secondary: item.clock };
		}
		if (item.at.getTime() <= now.getTime() + DAY) {
			if (item.kind === "blackout" && item.endClock) {
				return { primary: item.clock, secondary: `→ ${item.endClock}` };
			}
			const minutes = Math.max(0, Math.round((item.at.getTime() - now.getTime()) / 60_000));
			const later = minutes >= 60 ? `${Math.round(minutes / 60)}h` : `${minutes}m`;
			return { primary: item.clock, secondary: `in ${later}` };
		}
		return {
			primary: item.at.toLocaleDateString("en-US", { weekday: "short" }),
			secondary: item.clock,
		};
	};

	const renderBody = () => {
		if (pending) {
			return (
				<div className="px-6 py-7">
					<QueryState variant="loading" title="Loading the schedule" caption={false}>
						<div className="flex flex-col gap-3">
							<Skeleton className="h-1.5 w-full" />
							{Array.from({ length: 3 }).map((_, index) => (
								<div key={index} className="flex items-center gap-3">
									<Skeleton className="h-8 w-12" />
									<div className="flex flex-1 flex-col gap-2">
										<Skeleton className="h-3.5 w-1/2" />
										<Skeleton className="h-3 w-2/3" />
									</div>
								</div>
							))}
						</div>
					</QueryState>
				</div>
			);
		}

		if (error) {
			return (
				<div className="px-6 py-7">
					<QueryState
						variant="error"
						title="Couldn't load the schedule"
						description="The backup policies and maintenance windows failed."
						onRetry={onRetry}
					/>
				</div>
			);
		}

		if (items.length === 0 && failures.length === 0) {
			return (
				<div className="px-6 py-7">
					<QueryState
						variant="empty"
						icon={CalendarClock}
						title="Nothing scheduled"
						description="No backup schedules or maintenance windows in the next 7 days."
						action={
							canManageBackups ? (
								<Button variant="secondary" size="sm" className="h-9" asChild>
									<Link to="/backups">
										<CalendarPlus aria-hidden />
										Schedule backups
									</Link>
								</Button>
							) : undefined
						}
					/>
				</div>
			);
		}

		return (
			<div className="flex flex-col">
				{failures.length > 0 ? (
					<div className="flex items-start gap-2 border-t border-warning/20 bg-warning/[0.08] px-5 py-2.5">
						<TriangleAlert className="mt-0.5 size-[13px] shrink-0 text-warning" aria-hidden />
						<div className="flex-1 text-[12px] text-foreground">
							{failures.map((failure) => (
								<p key={failure.source}>{failure.message}</p>
							))}
						</div>
						<button
							type="button"
							className="text-[12px] font-medium text-foreground hover:text-primary"
							onClick={onRetry}
						>
							Retry
						</button>
					</div>
				) : null}

				{invalidSchedules > 0 ? (
					<div className="flex items-center gap-2 border-t border-warning/20 bg-warning/[0.08] px-5 py-2.5 text-[12px] text-foreground">
						<TriangleAlert className="size-[13px] shrink-0 text-warning" aria-hidden />
						<span className="flex-1">
							{invalidSchedules} schedule{invalidSchedules === 1 ? "" : "s"} couldn't be read
						</span>
						<Link to="/backups" className="font-medium hover:text-primary">
							View backups
						</Link>
					</div>
				) : null}

				{items.length > 0 ? (
					<div className="flex w-[340px] max-w-full flex-col gap-1.5 px-5 pb-4">
						<div className="flex items-center justify-between text-[11px] text-subtle">
							<span className="font-mono tracking-[0.8px]">NEXT 24H</span>
							{laterThisWeek > 0 ? <span>+{laterThisWeek} later this week</span> : null}
						</div>
						<div className="relative h-7 w-[300px] max-w-full">
							<div className="absolute inset-x-0 top-[13px] h-0.5 bg-border" />
							{windows.map((window) => (
								<span
									key={window.id}
									className="absolute top-[3px] h-[22px] rounded-[3px] bg-info/[0.18]"
									style={{ left: `${window.left}%`, width: `${window.width}%` }}
								/>
							))}
							{rulerTicks.map((tick) => (
								<span
									key={tick.label}
									className="absolute top-[10px] h-2 w-px bg-border-strong"
									style={{ left: `${tick.percent}%` }}
								/>
							))}
							<span className="absolute left-0 top-[3px] h-[22px] w-0.5 bg-primary" />
							{marks.map((mark) => (
								<span
									key={mark.id}
									title={mark.title}
									className={cn(
										"absolute top-[9px] size-2.5 -translate-x-1/2 rounded-full bg-card",
										mark.failed ? "outline-destructive" : "outline-subtle",
									)}
									style={{ left: `${mark.percent}%`, ...markerOutline }}
								/>
							))}
						</div>
						<div className="relative h-3.5 w-[300px] max-w-full">
							<span className="absolute left-0 font-mono text-[11px] text-subtle">now</span>
							{rulerTicks.map((tick) => (
								<span
									key={tick.label}
									className={cn(
										"absolute font-mono text-[11px] text-subtle",
										tick.percent > 88 ? "right-0" : "-translate-x-1/2",
									)}
									style={tick.percent > 88 ? undefined : { left: `${tick.percent}%` }}
								>
									{tick.label}
								</span>
							))}
						</div>
					</div>
				) : null}

				{groups.map((group) => (
					<div key={group.label} className="flex flex-col">
						<p className="border-t border-border px-5 pt-3 pb-1 font-mono text-[11px] tracking-[0.8px] text-subtle">
							{group.label.toUpperCase()}
						</p>
						<ul className="flex flex-col">
							{group.items.map((item) => {
								const when = whenFor(item);
								const isFirstBackup = item.id === firstBackup?.id;
								const Icon = item.kind === "blackout" ? Moon : Archive;
								return (
									<li
										key={item.id}
										className={cn(
											"flex flex-col gap-2 px-5 py-2.5",
											isFirstBackup && "bg-secondary",
										)}
									>
										<div className="flex items-start gap-3">
											<div className="flex w-[52px] shrink-0 flex-col gap-0.5 pt-0.5">
												<span className="whitespace-nowrap font-mono text-[12px] font-semibold">
													{when.primary}
												</span>
												<span className="whitespace-nowrap font-mono text-[11px] text-subtle">
													{when.secondary}
												</span>
											</div>
											<span
												className={cn(
													"flex size-6 shrink-0 items-center justify-center rounded-full",
													item.kind === "blackout"
														? "bg-info/15 text-info outline-info"
														: "bg-secondary text-muted-foreground outline-muted-foreground/40",
												)}
												style={markerOutline}
											>
												<Icon className="size-[13px]" aria-hidden />
											</span>
											<div className="flex min-w-0 flex-1 flex-col gap-0.5">
												<p className="truncate text-[13px] font-medium">{item.title}</p>
												<p
													className={cn(
														"line-clamp-2 text-[12px] leading-4 text-subtle",
														item.failed && "text-destructive",
													)}
												>
													{item.meta}
												</p>
											</div>
										</div>
										{isFirstBackup && canManageBackups ? (
											<div className="flex items-center gap-1.5 pl-16">
												<Button
													variant="secondary"
													className="h-7 gap-2 px-3.5 text-[14px] has-[>svg]:px-3.5"
													disabled={backupPending}
													onClick={() => item.policyId && onBackupNow(item.policyId)}
												>
													<Archive aria-hidden />
													Back up now
												</Button>
												<Button
													variant="ghost"
													className="h-7 gap-2 px-3.5 text-[14px] has-[>svg]:px-3.5"
													asChild
												>
													<Link to={`/backups?server=${item.serverId}`}>
														<CalendarClock aria-hidden />
														Edit
													</Link>
												</Button>
											</div>
										) : null}
									</li>
								);
							})}
						</ul>
					</div>
				))}
			</div>
		);
	};

	return (
		<OverviewPanel title="Up next" count={items.length} rightLabel="schedules">
			{renderBody()}
		</OverviewPanel>
	);
}
