import {
	Archive,
	ArchiveX,
	BellRing,
	CircleCheck,
	FileWarning,
	HeartPulse,
	TriangleAlert,
	type LucideIcon,
} from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import type { AttentionItem, AttentionKind, SourceFailure } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { OverviewPanel } from "./overview-panel";

const kindStyles: Record<AttentionKind, { icon: LucideIcon; className: string }> = {
	backup: { icon: ArchiveX, className: "bg-destructive/12 text-destructive" },
	health: { icon: HeartPulse, className: "bg-destructive/12 text-destructive" },
	alert: { icon: BellRing, className: "bg-warning/12 text-warning" },
};

interface NeedsAttentionProps {
	items: AttentionItem[];
	pending: boolean;
	error: boolean;
	failures: SourceFailure[];
	alertRulesActive: number;
	healthyChecks: number;
	canManageBackups: boolean;
	canViewBackups: boolean;
	canViewHealth: boolean;
	canViewServers: boolean;
	canViewAlerts: boolean;
	backupPending: boolean;
	onBackupNow: (policyId: string) => void;
	onRetry: () => void;
}

export function NeedsAttention({
	items,
	pending,
	error,
	failures,
	alertRulesActive,
	healthyChecks,
	canManageBackups,
	canViewBackups,
	canViewHealth,
	canViewServers,
	canViewAlerts,
	backupPending,
	onBackupNow,
	onRetry,
}: NeedsAttentionProps) {
	const visibleItems = items.slice(0, 4);

	const renderActions = (item: AttentionItem) => {
		if (item.kind === "backup") {
			return (
				<>
					{canViewBackups ? (
						<Button variant="ghost" size="sm" className="gap-2 px-3.5 has-[>svg]:px-3.5" asChild>
							<Link to={item.href}>
								<FileWarning aria-hidden />
								View error
							</Link>
						</Button>
					) : null}
					{canManageBackups ? (
						<Button
							size="sm"
							className="gap-2 px-3.5 has-[>svg]:px-3.5"
							disabled={backupPending}
							onClick={() => item.policyId && onBackupNow(item.policyId)}
						>
							<Archive aria-hidden />
							Back up now
						</Button>
					) : null}
				</>
			);
		}

		if (item.kind === "health") {
			return canViewHealth ? (
				<Button variant="ghost" size="sm" asChild>
					<Link to={item.href}>View checks</Link>
				</Button>
			) : null;
		}

		if (item.hrefKind === "server") {
			if (canViewServers) {
				return (
					<Button variant="ghost" size="sm" asChild>
						<Link to={item.href}>Open server</Link>
					</Button>
				);
			}
			if (canViewAlerts) {
				return (
					<Button variant="ghost" size="sm" asChild>
						<Link to="/alerts">View alerts</Link>
					</Button>
				);
			}
			return null;
		}

		return canViewAlerts ? (
			<Button variant="ghost" size="sm" asChild>
				<Link to="/alerts">View alerts</Link>
			</Button>
		) : null;
	};

	const renderBody = () => {
		if (pending) {
			return (
				<div className="px-6 py-7">
					<QueryState variant="loading" title="Loading attention items" caption={false}>
						<div className="flex flex-col gap-3">
							{Array.from({ length: 3 }).map((_, index) => (
								<div key={index} className="flex items-center gap-3.5">
									<Skeleton className="size-8 rounded-lg" />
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
						title="Couldn't load attention items"
						description="The alert, health and backup sources failed."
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
						tone="success"
						icon={CircleCheck}
						title="All clear"
						description="No firing alerts, failing health checks or failed backups right now."
						footer={`${alertRulesActive} alert rules active · ${healthyChecks} health checks healthy`}
					/>
				</div>
			);
		}

		return (
			<div className="flex flex-col">
				{visibleItems.length > 0 ? (
					<ul className="flex flex-col border-t border-border">
						{visibleItems.map((item) => {
							const style = kindStyles[item.kind];
							const Icon = style.icon;
							return (
								<li
									key={item.id}
									className={cn(
										"flex flex-wrap items-center gap-x-3.5 gap-y-2 border-b border-border px-5 py-3.5 last:border-b-0",
										item.kind === "backup" && "bg-destructive/[0.04]",
									)}
								>
									<span
										className={cn(
											"flex size-8 shrink-0 items-center justify-center rounded-lg",
											style.className,
										)}
									>
										<Icon className="size-4" aria-hidden />
									</span>
									<div className="flex min-w-[160px] flex-1 flex-col gap-[3px]">
										<p className="truncate text-[14px] leading-tight font-medium">{item.title}</p>
										<p className="truncate text-[12px] leading-tight text-subtle">{item.meta}</p>
									</div>
									<div className="ml-auto flex shrink-0 items-center gap-1.5">
										{renderActions(item)}
									</div>
								</li>
							);
						})}
					</ul>
				) : null}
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
			</div>
		);
	};

	return (
		<OverviewPanel
			title="Needs attention"
			count={Math.min(items.length, 4)}
			linkLabel={canViewAlerts ? "All alerts" : undefined}
			linkHref="/alerts"
		>
			{renderBody()}
		</OverviewPanel>
	);
}
