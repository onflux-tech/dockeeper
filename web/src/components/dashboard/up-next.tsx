import { CalendarClock, RefreshCw, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { groupUpNextItems, type SourceFailure, type UpNextItem } from "@/lib/overview";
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
	const groups = groupUpNextItems(items);
	const firstBackup = items.find((item) => item.kind === "backup");

	const renderBody = () => {
		if (pending) {
			return (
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
			);
		}

		if (error) {
			return (
				<QueryState
					variant="error"
					title="Couldn't load the schedule"
					description="The backup policies and maintenance windows failed."
					onRetry={onRetry}
				/>
			);
		}

		if (items.length === 0 && failures.length === 0) {
			return (
				<QueryState
					variant="empty"
					title="Nothing scheduled"
					description="No backup schedules or maintenance windows in the next 7 days."
					action={
						canManageBackups ? (
							<Button variant="secondary" size="sm" asChild>
								<Link to="/backups">Schedule backups</Link>
							</Button>
						) : undefined
					}
				/>
			);
		}

		return (
			<div className="flex flex-col gap-3">
				{failures.length > 0 ? (
					<div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/12 px-3 py-2">
						<TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
						<div className="flex-1 text-xs text-muted-foreground">
							{failures.map((failure) => (
								<p key={failure.source}>{failure.message}</p>
							))}
						</div>
						<Button variant="ghost" size="xs" onClick={onRetry}>
							<RefreshCw aria-hidden />
							Retry
						</Button>
					</div>
				) : null}

				{invalidSchedules > 0 ? (
					<div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/12 px-3 py-2 text-xs text-muted-foreground">
						<TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
						<span className="flex-1">
							{invalidSchedules} schedule{invalidSchedules === 1 ? "" : "s"} couldn't be read
						</span>
						<Link to="/backups" className="text-[13px] hover:text-foreground">
							View backups
						</Link>
					</div>
				) : null}

				{items.length > 0 ? (
					<div className="relative h-5">
						<div className="absolute inset-x-0 top-3 h-px bg-border" />
						{[0, 25, 50, 75, 100].map((position) => (
							<span
								key={position}
								className="absolute top-2 size-2 -translate-x-1/2 rounded-full border border-border bg-card"
								style={{ left: `${position}%` }}
							/>
						))}
						<span className="absolute left-0 top-0 text-[10px] text-subtle">now</span>
						<span className="absolute right-0 top-0 text-[10px] text-subtle">+24h</span>
					</div>
				) : null}

				{groups.map((group) => (
					<div key={group.label} className="flex flex-col gap-1">
						<p className="text-[10px] font-medium tracking-[0.08em] text-subtle">
							{group.label.toUpperCase()}
						</p>
						<ul className="flex flex-col divide-y divide-border">
							{group.items.map((item) => (
								<li key={item.id} className="flex items-center gap-3 py-2">
									<div className="flex w-12 shrink-0 flex-col items-end">
										<span className="font-mono text-[12px] font-semibold">{item.eta}</span>
										<span className="font-mono text-[11px] text-subtle">{item.clock}</span>
									</div>
									<span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
										<CalendarClock className="size-3" aria-hidden />
									</span>
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm">{item.title}</p>
										<p
											className={cn(
												"truncate text-xs text-muted-foreground",
												item.meta.endsWith("last run failed") && "text-destructive",
											)}
										>
											{item.meta}
										</p>
									</div>
									{item.id === firstBackup?.id && canManageBackups ? (
										<div className="flex shrink-0 items-center gap-1">
											<Button
												variant="secondary"
												size="xs"
												disabled={backupPending}
												onClick={() => item.policyId && onBackupNow(item.policyId)}
											>
												Back up now
											</Button>
											<Button variant="ghost" size="xs" asChild>
												<Link to={`/backups?server=${item.serverId}`}>Edit</Link>
											</Button>
										</div>
									) : null}
								</li>
							))}
						</ul>
					</div>
				))}
			</div>
		);
	};

	return <OverviewPanel title="Up next">{renderBody()}</OverviewPanel>;
}
