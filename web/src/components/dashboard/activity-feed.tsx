import { Activity } from "lucide-react";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import type { EventRecord } from "@/hooks/use-events";
import { eventTypeLabel } from "@/lib/events";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { OverviewPanel } from "./overview-panel";

interface ActivityFeedProps {
	events: EventRecord[];
	pending: boolean;
	error: boolean;
	canViewEvents: boolean;
	onRetry: () => void;
}

const severityStyles: Record<string, string> = {
	info: "bg-primary/12 text-primary",
	warning: "bg-warning/12 text-warning",
	critical: "bg-destructive/12 text-destructive",
};

export function ActivityFeed({
	events,
	pending,
	error,
	canViewEvents,
	onRetry,
}: ActivityFeedProps) {
	const renderBody = () => {
		if (pending) {
			return (
				<QueryState variant="loading" title="Loading activity" caption={false}>
					<div className="flex flex-col gap-3">
						{Array.from({ length: 4 }).map((_, index) => (
							<div key={index} className="flex items-center gap-3">
								<Skeleton className="size-8 rounded-lg" />
								<div className="flex flex-1 flex-col gap-2">
									<Skeleton className="h-3.5 w-1/2" />
									<Skeleton className="h-3 w-1/3" />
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
					title="Couldn't load activity"
					description="The event stream failed to load."
					onRetry={onRetry}
				/>
			);
		}

		if (events.length === 0) {
			return (
				<QueryState
					variant="empty"
					title="No events yet"
					description="Fleet activity shows up here as it happens."
				/>
			);
		}

		return (
			<ul className="flex flex-col divide-y divide-border">
				{events.map((event) => {
					const target =
						[event.server_name, event.container_name].filter(Boolean).join(" / ") || "—";
					return (
						<li key={event.id} className="flex items-center gap-3 py-2.5">
							<span
								className={cn(
									"flex size-8 shrink-0 items-center justify-center rounded-lg",
									severityStyles[event.severity] ?? severityStyles.info,
								)}
							>
								<Activity className="size-4" aria-hidden />
							</span>
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm font-medium">{eventTypeLabel(event.event_type)}</p>
								<p className="truncate text-xs text-muted-foreground">{target}</p>
							</div>
							<span className="shrink-0 text-xs text-subtle">{relativeTime(event.timestamp)}</span>
						</li>
					);
				})}
			</ul>
		);
	};

	return (
		<OverviewPanel
			title="Activity"
			linkLabel={canViewEvents ? "View all" : undefined}
			linkHref="/events"
		>
			{renderBody()}
		</OverviewPanel>
	);
}
