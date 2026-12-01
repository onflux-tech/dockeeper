import { Archive, CalendarClock, Moon, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { buildUpNextItems, type SourceFailure } from "@/lib/overview";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	BlackoutWindowRecord,
	ServerRecord,
} from "@/types/pocketbase";

interface ServerUpNextProps {
	server: ServerRecord;
	policies: BackupPolicyRecord[];
	blackouts: BlackoutWindowRecord[];
	backupRecords: BackupRecordRecord[];
	pending: boolean;
	error: boolean;
	failures: SourceFailure[];
	canViewBackups: boolean;
	onRetry: () => void;
}

export function ServerUpNext({
	server,
	policies,
	blackouts,
	backupRecords,
	pending,
	error,
	failures,
	canViewBackups,
	onRetry,
}: ServerUpNextProps) {
	const now = new Date();
	const serverBlackouts = blackouts.filter(
		(blackout) => blackout.server_ids.length === 0 || blackout.server_ids.includes(server.id),
	);
	const { items } = buildUpNextItems({
		policies: policies.filter((policy) => policy.server === server.id),
		blackouts: serverBlackouts,
		backups: backupRecords,
		servers: [server],
		now,
	});
	const visible = items.slice(0, 5);

	return (
		<section className="flex w-full flex-col overflow-hidden rounded-[10px] border border-border bg-card">
			<div className="flex h-[46px] items-center justify-between gap-2 px-4">
				<h2 className="text-[14px] leading-[normal] font-semibold">Up next</h2>
				{canViewBackups ? (
					<Link
						to={`/backups?server=${server.id}`}
						className="text-[12px] leading-[normal] font-medium text-muted-foreground hover:text-foreground"
					>
						Schedules
					</Link>
				) : null}
			</div>

			{pending ? (
				<div className="border-t border-border px-4 py-5">
					<QueryState variant="loading" title="Loading schedules" caption={false}>
						<div className="flex flex-col gap-3">
							{Array.from({ length: 3 }).map((_, index) => (
								<div key={index} className="flex items-center gap-2.5">
									<Skeleton className="h-3.5 w-11" />
									<Skeleton className="size-3.5" />
									<div className="flex flex-1 flex-col gap-1.5">
										<Skeleton className="h-3.5 w-2/3" />
										<Skeleton className="h-3 w-1/2" />
									</div>
								</div>
							))}
						</div>
					</QueryState>
				</div>
			) : error ? (
				<div className="border-t border-border px-4 py-6">
					<QueryState
						variant="error"
						title="Couldn't load the schedule"
						description="The backup policies and maintenance windows failed."
						onRetry={onRetry}
					/>
				</div>
			) : visible.length === 0 && failures.length === 0 ? (
				<div className="border-t border-border px-4 py-6">
					<QueryState
						variant="empty"
						icon={CalendarClock}
						title="Nothing scheduled"
						description="No backup schedules or maintenance windows in the next 7 days."
					/>
				</div>
			) : (
				<div className="flex flex-col">
					{visible.map((item) => {
						const Icon = item.kind === "blackout" ? Moon : Archive;
						const whenLabel =
							item.at.toDateString() === now.toDateString()
								? item.clock
								: item.at.toLocaleDateString("en-US", { weekday: "short" });
						return (
							<div
								key={item.id}
								className="flex items-center gap-2.5 border-t border-border px-4 py-[9px]"
							>
								<span className="w-[44px] shrink-0 font-mono text-[12px] leading-[normal] font-semibold">
									{whenLabel}
								</span>
								<Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
								<div className="flex min-w-0 flex-1 flex-col gap-[1px]">
									<p className="truncate text-[13px] leading-[normal]">{item.title}</p>
									<p className="truncate text-[11px] leading-[normal] text-subtle">{item.meta}</p>
								</div>
							</div>
						);
					})}

					{failures.length > 0 ? (
						<div className="flex items-start gap-2 border-t border-warning/20 bg-warning/[0.08] px-4 py-2.5">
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
				</div>
			)}
		</section>
	);
}
