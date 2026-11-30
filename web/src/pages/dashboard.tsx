import { useState } from "react";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { FirstRun } from "@/components/dashboard/first-run";
import { NeedsAttention } from "@/components/dashboard/needs-attention";
import { OverviewBanner } from "@/components/dashboard/overview-banner";
import { OverviewHeader } from "@/components/dashboard/overview-header";
import { OverviewStats } from "@/components/dashboard/overview-stats";
import { ServersTable } from "@/components/dashboard/servers-table";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { UpNext } from "@/components/dashboard/up-next";
import { Skeleton } from "@/components/ui/skeleton";
import { useTriggerBackup } from "@/hooks/use-backups";
import { useHasCapability } from "@/hooks/use-permissions";
import { useOverview } from "@/hooks/use-overview";
import { overviewSubtitle, type OverviewRange } from "@/lib/overview";

export default function DashboardPage() {
	const [range, setRange] = useState<OverviewRange>("24h");
	const overview = useOverview(range);
	const triggerBackup = useTriggerBackup();
	const sources = overview.sources;

	const canManageServers = useHasCapability("servers.manage");
	const canManageBackups = useHasCapability("backups.manage");
	const canViewBackups = useHasCapability("backups.view");
	const canViewHealth = useHasCapability("health.view");
	const canViewServers = useHasCapability("servers.view");
	const canViewAlerts = useHasCapability("alerts.view");
	const canViewEvents = useHasCapability("events.view");

	const firstRun =
		!sources.servers.pending && !sources.servers.error && overview.servers.length === 0;

	const subtitlePending =
		sources.servers.pending ||
		sources.alerts.pending ||
		sources.health.pending ||
		sources.backups.pending;

	const subtitle = subtitlePending ? (
		<Skeleton className="h-4 w-64" />
	) : (
		overviewSubtitle({
			firstRun,
			attention: overview.attention.length,
			scheduled: overview.upNext.length,
			attentionFailed: overview.failures.attention.length > 0,
			schedulesFailed: overview.failures.upNext.length > 0,
		})
	);

	const setupFailed = sources.servers.error || sources.alerts.error || sources.policies.error;
	const setupPending = !overview.setupReady && !setupFailed;

	const attentionPending =
		sources.alerts.pending && sources.health.pending && sources.backups.pending;
	const attentionError = sources.alerts.error && sources.health.error && sources.backups.error;
	const upNextPending = sources.policies.pending && sources.blackouts.pending;
	const upNextError = sources.policies.error && sources.blackouts.error;

	const checklist = setupFailed ? null : (
		<SetupChecklist steps={overview.setup} firstRun={firstRun} pending={setupPending} />
	);

	return (
		<div className="flex flex-col gap-6">
			<OverviewHeader
				title="Overview"
				subtitle={subtitle}
				range={range}
				onRangeChange={setRange}
				canManageServers={canManageServers}
				firstRun={firstRun}
			/>

			{firstRun ? (
				<FirstRun canManageServers={canManageServers} checklist={checklist} />
			) : (
				<>
					<OverviewBanner
						staleAt={overview.staleAt}
						onRetry={overview.refetchAll}
						retrying={overview.isFetching}
					/>

					<OverviewStats
						counts={overview.counts}
						sources={sources}
						staleAt={overview.staleAt}
						range={range}
					/>

					<div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
						<div className="flex flex-col gap-6">
							<NeedsAttention
								items={overview.attention}
								pending={attentionPending}
								error={attentionError}
								failures={overview.failures.attention}
								alertRulesActive={overview.alerts.filter((rule) => rule.enabled).length}
								healthyChecks={
									overview.healthChecks.filter(
										(check) => check.enabled && check.status === "healthy",
									).length
								}
								canManageBackups={canManageBackups}
								canViewBackups={canViewBackups}
								canViewHealth={canViewHealth}
								canViewServers={canViewServers}
								canViewAlerts={canViewAlerts}
								backupPending={triggerBackup.isPending}
								onBackupNow={(policyId) => triggerBackup.mutate(policyId)}
								onRetry={overview.refetchAttention}
							/>
							<ServersTable
								servers={overview.servers}
								byServer={overview.containerSummary?.by_server ?? {}}
								containersPending={sources.containers.pending}
								containersError={sources.containers.error}
								pending={sources.servers.pending}
								error={sources.servers.error}
								canViewServers={canViewServers}
								onRetry={overview.refetch.servers}
							/>
							<ActivityFeed
								events={overview.events}
								pending={sources.events.pending}
								error={sources.events.error}
								canViewEvents={canViewEvents}
								onRetry={overview.refetch.events}
							/>
						</div>

						<div className="flex flex-col gap-6">
							<UpNext
								items={overview.upNext}
								pending={upNextPending}
								error={upNextError}
								failures={overview.failures.upNext}
								invalidSchedules={overview.invalidSchedules}
								canManageBackups={canManageBackups}
								onBackupNow={(policyId) => triggerBackup.mutate(policyId)}
								backupPending={triggerBackup.isPending}
								onRetry={overview.refetchUpNext}
							/>
							{checklist}
						</div>
					</div>
				</>
			)}
		</div>
	);
}
