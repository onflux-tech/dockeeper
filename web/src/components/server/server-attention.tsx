import {
	BellRing,
	CircleArrowUp,
	CircleCheck,
	HeartPulse,
	OctagonAlert,
	RotateCw,
	TriangleAlert,
} from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { relativeTime } from "@/lib/format";
import { buildAttentionItems, rangeSince, type SourceFailure } from "@/lib/overview";
import type {
	AlertRuleRecord,
	BackupRecordRecord,
	ContainerRecord,
	HealthCheckRecord,
	ServerRecord,
} from "@/types/pocketbase";

interface ServerAttentionProps {
	server: ServerRecord;
	alerts: AlertRuleRecord[];
	healthChecks: HealthCheckRecord[];
	backupRecords: BackupRecordRecord[];
	containers: ContainerRecord[];
	pending: boolean;
	error: boolean;
	failures: SourceFailure[];
	canManageBackups: boolean;
	canViewHealth: boolean;
	canViewAlerts: boolean;
	backupPending: boolean;
	onRetryBackup: (policyId: string) => void;
	onReviewUpdates: () => void;
	onRetry: () => void;
}

export function ServerAttention({
	server,
	alerts,
	healthChecks,
	backupRecords,
	containers,
	pending,
	error,
	failures,
	canManageBackups,
	canViewHealth,
	canViewAlerts,
	backupPending,
	onRetryBackup,
	onReviewUpdates,
	onRetry,
}: ServerAttentionProps) {
	const isOffline = server.status === "offline";
	const serverByContainer = Object.fromEntries(
		containers.map((container) => [container.id, container.server]),
	);

	const alertAndHealth = buildAttentionItems({
		alerts,
		healthChecks,
		backups: [],
		servers: [server],
		serverByContainer,
		since: rangeSince("24h"),
		now: new Date(),
	}).filter((item) => item.serverId === server.id);

	const failedBackups = backupRecords
		.filter((record) => record.status === "failed")
		.sort((a, b) => new Date(b.started_at || 0).getTime() - new Date(a.started_at || 0).getTime());

	const updatable = containers.filter((container) => container.update_available);
	const totalCount = failedBackups.length + alertAndHealth.length + (updatable.length > 0 ? 1 : 0);

	return (
		<section className="flex w-full flex-col overflow-hidden rounded-[10px] border border-border bg-card">
			<div className="flex h-[46px] items-center gap-2 px-4">
				<h2 className="text-[14px] leading-[normal] font-semibold">Needs attention</h2>
				{totalCount > 0 ? (
					<span className="inline-flex h-5 items-center rounded-[10px] bg-destructive/15 px-[7px] font-mono text-[11px] leading-[normal] font-semibold text-destructive">
						{totalCount}
					</span>
				) : null}
			</div>

			{pending ? (
				<div className="border-t border-border px-4 py-5">
					<QueryState variant="loading" title="Loading attention items" caption={false}>
						<div className="flex flex-col gap-3">
							{Array.from({ length: 2 }).map((_, index) => (
								<div key={index} className="flex items-start gap-2.5">
									<Skeleton className="size-4 rounded-full" />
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
						title="Couldn't load attention items"
						description="The alert, health and backup sources failed."
						onRetry={onRetry}
					/>
				</div>
			) : totalCount === 0 && failures.length === 0 ? (
				<div className="border-t border-border px-4 py-6">
					<QueryState
						variant="empty"
						tone="success"
						icon={CircleCheck}
						title="All clear"
						description="No firing alerts, failing health checks or failed backups right now."
					/>
				</div>
			) : (
				<div className="flex flex-col">
					{failedBackups.map((record) => {
						const target = record.volume_name || record.app_name || record.target_label || "backup";
						const retryDisabled = !canManageBackups || !record.policy || isOffline || backupPending;
						const retryBtn = (
							<Button
								variant="secondary"
								className="h-7 shrink-0 gap-1.5 px-2.5 text-[12px]"
								disabled={retryDisabled}
								onClick={() => record.policy && onRetryBackup(record.policy)}
							>
								<RotateCw className="size-3.5" aria-hidden />
								Retry
							</Button>
						);
						return (
							<div
								key={record.id}
								className="flex items-start gap-2.5 border-t border-border px-4 py-3"
							>
								<OctagonAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
								<div className="flex min-w-0 flex-1 flex-col gap-0.5">
									<p className="truncate text-[13px] leading-[normal] font-medium">
										Backup failed · {target}
									</p>
									<p className="text-[12px] leading-[normal] text-subtle">
										{record.error || "backup failed"}
										{record.started_at ? ` · ${relativeTime(record.started_at)}` : ""}
									</p>
								</div>
								{isOffline ? (
									<Tooltip>
										<TooltipTrigger asChild>
											<span className="inline-flex">{retryBtn}</span>
										</TooltipTrigger>
										<TooltipContent>Server is offline</TooltipContent>
									</Tooltip>
								) : (
									retryBtn
								)}
							</div>
						);
					})}

					{alertAndHealth.map((item) => {
						const Icon = item.kind === "health" ? HeartPulse : BellRing;
						return (
							<div
								key={item.id}
								className="flex items-start gap-2.5 border-t border-border px-4 py-3"
							>
								<Icon
									className={
										item.kind === "health"
											? "mt-0.5 size-4 shrink-0 text-destructive"
											: "mt-0.5 size-4 shrink-0 text-warning"
									}
									aria-hidden
								/>
								<div className="flex min-w-0 flex-1 flex-col gap-0.5">
									<p className="truncate text-[13px] leading-[normal] font-medium">{item.title}</p>
									<p className="text-[12px] leading-[normal] text-subtle">{item.meta}</p>
								</div>
								{(item.kind === "health" && canViewHealth) ||
								(item.kind === "alert" && canViewAlerts) ? (
									<Button variant="secondary" className="h-7 shrink-0 px-2.5 text-[12px]" asChild>
										<Link to={item.href}>{item.kind === "health" ? "Checks" : "Alerts"}</Link>
									</Button>
								) : null}
							</div>
						);
					})}

					{updatable.length > 0 ? (
						<div className="flex items-start gap-2.5 border-t border-border px-4 py-3">
							<CircleArrowUp className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
							<div className="flex min-w-0 flex-1 flex-col gap-0.5">
								<p className="truncate text-[13px] leading-[normal] font-medium">
									Image update{updatable.length === 1 ? "" : "s"} for {updatable.length} container
									{updatable.length === 1 ? "" : "s"}
								</p>
								<p className="text-[12px] leading-[normal] text-subtle">
									{updatable
										.slice(0, 3)
										.map((container) => container.name)
										.join(", ")}
									{updatable.length > 3 ? ` +${updatable.length - 3}` : ""}
								</p>
							</div>
							<Button
								variant="secondary"
								className="h-7 shrink-0 px-2.5 text-[12px]"
								onClick={onReviewUpdates}
							>
								Review
							</Button>
						</div>
					) : null}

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
