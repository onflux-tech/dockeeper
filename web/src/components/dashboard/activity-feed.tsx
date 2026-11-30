import { Activity, CircleCheck, CircleX, TriangleAlert, type LucideIcon } from "lucide-react";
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

const severityStyles: Record<string, { icon: LucideIcon; className: string }> = {
	info: { icon: CircleCheck, className: "bg-primary/12 text-primary" },
	warning: { icon: TriangleAlert, className: "bg-warning/12 text-warning" },
	critical: { icon: CircleX, className: "bg-destructive/12 text-destructive" },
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
				<div className="px-6 py-7">
					<QueryState variant="loading" title="Loading activity" caption={false}>
						<div className="flex flex-col gap-3">
							{Array.from({ length: 4 }).map((_, index) => (
								<div key={index} className="flex items-center gap-3">
									<Skeleton className="size-7 rounded-md" />
									<div className="flex flex-1 flex-col gap-2">
										<Skeleton className="h-3.5 w-1/2" />
										<Skeleton className="h-3 w-1/3" />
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
						title="Couldn't load activity"
						description="The event stream failed to load."
						onRetry={onRetry}
					/>
				</div>
			);
		}

		if (events.length === 0) {
			return (
				<div className="px-6 py-7">
					<QueryState
						variant="empty"
						icon={Activity}
						title="No events yet"
						description="Container actions, alerts and updates show up here as they happen."
					/>
				</div>
			);
		}

		return (
			<ul className="flex flex-col">
				{events.map((event) => {
					const target =
						[event.server_name, event.container_name].filter(Boolean).join(" / ") || "—";
					const severity = severityStyles[event.severity] ?? severityStyles.info;
					const Icon = severity.icon;
					return (
						<li key={event.id} className="flex items-center gap-3 px-5 py-3">
							<span
								className={cn(
									"flex size-7 shrink-0 items-center justify-center rounded-full",
									severity.className,
								)}
							>
								<Icon className="size-3.5" aria-hidden />
							</span>
							<div className="flex min-w-0 flex-1 flex-col gap-0.5">
								<p className="truncate text-[13px] leading-tight font-medium">
									{eventTypeLabel(event.event_type)}
								</p>
								<p className="truncate text-[12px] leading-tight text-subtle">
									{target} · {relativeTime(event.timestamp)}
								</p>
							</div>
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
