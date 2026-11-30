import {
	ArchiveX,
	BellRing,
	HeartPulse,
	RefreshCw,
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
	health: { icon: HeartPulse, className: "bg-warning/12 text-warning" },
	alert: { icon: BellRing, className: "bg-destructive/12 text-destructive" },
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
						<Button variant="ghost" size="xs" asChild>
							<Link to={item.href}>View error</Link>
						</Button>
					) : null}
					{canManageBackups ? (
						<Button
							variant="secondary"
							size="xs"
							disabled={backupPending}
							onClick={() => item.policyId && onBackupNow(item.policyId)}
						>
							Back up now
						</Button>
					) : null}
				</>
			);
		}

		if (item.kind === "health") {
			return canViewHealth ? (
				<Button variant="ghost" size="xs" asChild>
					<Link to={item.href}>View checks</Link>
				</Button>
			) : null;
		}

		if (item.hrefKind === "server") {
			if (canViewServers) {
				return (
					<Button variant="ghost" size="xs" asChild>
						<Link to={item.href}>Open server</Link>
					</Button>
				);
			}
			if (canViewAlerts) {
				return (
					<Button variant="ghost" size="xs" asChild>
						<Link to="/alerts">View alerts</Link>
					</Button>
				);
			}
			return null;
		}

		return canViewAlerts ? (
			<Button variant="ghost" size="xs" asChild>
				<Link to="/alerts">View alerts</Link>
			</Button>
		) : null;
	};

	const renderBody = () => {
		if (pending) {
			return (
				<QueryState variant="loading" title="Loading attention items" caption={false}>
					<div className="flex flex-col gap-3">
						{Array.from({ length: 3 }).map((_, index) => (
							<div key={index} className="flex items-center gap-3">
								<Skeleton className="size-8 rounded-lg" />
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
					title="Couldn't load attention items"
					description="The alert, health and backup sources failed."
					onRetry={onRetry}
				/>
			);
		}

		if (items.length === 0 && failures.length === 0) {
			return (
				<QueryState
					variant="empty"
					tone="success"
					title="All clear"
					description="No firing alerts, failing health checks or failed backups right now."
					footer={`${alertRulesActive} alert rules active · ${healthyChecks} health checks healthy`}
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
				{visibleItems.length > 0 ? (
					<ul className="flex flex-col divide-y divide-border">
						{visibleItems.map((item) => {
							const style = kindStyles[item.kind];
							const Icon = style.icon;
							return (
								<li key={item.id} className="flex items-center gap-3 py-3">
									<span
										className={cn(
											"flex size-8 shrink-0 items-center justify-center rounded-lg",
											style.className,
										)}
									>
										<Icon className="size-4" aria-hidden />
									</span>
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm font-medium">{item.title}</p>
										<p className="truncate text-xs text-muted-foreground">{item.meta}</p>
									</div>
									<div className="flex shrink-0 items-center gap-1">{renderActions(item)}</div>
								</li>
							);
						})}
					</ul>
				) : null}
			</div>
		);
	};

	return (
		<OverviewPanel
			title="Needs attention"
			count={items.length}
			linkLabel={canViewAlerts ? "All alerts" : undefined}
			linkHref="/alerts"
		>
			{renderBody()}
		</OverviewPanel>
	);
}
