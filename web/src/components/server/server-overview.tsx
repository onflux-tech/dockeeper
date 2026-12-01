import { RefreshCw, TriangleAlert } from "lucide-react";
import { ServerAttention } from "@/components/server/server-attention";
import { ServerCharts } from "@/components/server/server-charts";
import { ServerFacts } from "@/components/server/server-facts";
import { ServerUpNext } from "@/components/server/server-up-next";
import { ServerWorkloads } from "@/components/server/server-workloads";
import type { MetricPoint, TimeRange } from "@/hooks/use-server-metrics";
import type { SourceFailure } from "@/lib/overview";
import type {
	AlertRuleRecord,
	BackupPolicyRecord,
	BackupRecordRecord,
	BlackoutWindowRecord,
	ContainerRecord,
	HealthCheckRecord,
	HostAppRecord,
	ServerRecord,
} from "@/types/pocketbase";

interface ServerOverviewProps {
	server: ServerRecord;
	metrics: MetricPoint[];
	metricsPending: boolean;
	metricsError: boolean;
	range: TimeRange;
	onRangeChange: (range: TimeRange) => void;
	onRetryMetrics: () => void;
	containers: ContainerRecord[];
	hostApps: HostAppRecord[];
	workloadsPending: boolean;
	workloadsError: boolean;
	workloadsPartialError?: string;
	onRetryWorkloads: () => void;
	alerts: AlertRuleRecord[];
	healthChecks: HealthCheckRecord[];
	backupPolicies: BackupPolicyRecord[];
	backupRecords: BackupRecordRecord[];
	blackouts: BlackoutWindowRecord[];
	attentionPending: boolean;
	attentionError: boolean;
	attentionFailures: SourceFailure[];
	onRetryAttention: () => void;
	upNextPending: boolean;
	upNextError: boolean;
	upNextFailures: SourceFailure[];
	onRetryUpNext: () => void;
	backupPending: boolean;
	onRetryBackup: (policyId: string) => void;
	onOpenContainers: () => void;
	onReviewUpdates?: () => void;
	canViewContainers: boolean;
	canManageContainers: boolean;
	canManageApps: boolean;
	canViewBackups: boolean;
	canManageBackups: boolean;
	canViewHealth: boolean;
	canViewAlerts: boolean;
	canManageServers: boolean;
}

export function ServerOverview({
	server,
	metrics,
	metricsPending,
	metricsError,
	range,
	onRangeChange,
	onRetryMetrics,
	containers,
	hostApps,
	workloadsPending,
	workloadsError,
	workloadsPartialError,
	onRetryWorkloads,
	alerts,
	healthChecks,
	backupPolicies,
	backupRecords,
	blackouts,
	attentionPending,
	attentionError,
	attentionFailures,
	onRetryAttention,
	upNextPending,
	upNextError,
	upNextFailures,
	onRetryUpNext,
	backupPending,
	onRetryBackup,
	onOpenContainers,
	onReviewUpdates,
	canViewContainers,
	canManageContainers,
	canManageApps,
	canViewBackups,
	canManageBackups,
	canViewHealth,
	canViewAlerts,
	canManageServers,
}: ServerOverviewProps) {
	const partialFailures = [
		...(metricsError && metrics.length > 0 ? ["metrics"] : []),
		...(workloadsPartialError ? ["workloads"] : []),
	];

	return (
		<div className="flex flex-col gap-4">
			{partialFailures.length > 0 ? (
				<div className="flex items-center gap-2 rounded-lg border border-warning/20 bg-warning/[0.08] px-3 py-2.5">
					<TriangleAlert className="size-[13px] shrink-0 text-warning" aria-hidden />
					<span className="flex-1 text-[12px] text-foreground">
						Some overview data couldn&apos;t refresh · showing available sections
					</span>
					<RefreshCw className="size-3 text-foreground" aria-hidden />
					<button
						type="button"
						onClick={() => {
							onRetryMetrics();
							onRetryWorkloads();
						}}
						className="text-[12px] font-medium text-foreground hover:text-primary"
					>
						Retry
					</button>
				</div>
			) : null}

			<div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
				<div className="flex min-w-0 flex-col gap-4">
					<ServerCharts
						server={server}
						metrics={metrics}
						range={range}
						onRangeChange={onRangeChange}
						isPending={metricsPending}
						isError={metricsError}
						onRetry={onRetryMetrics}
					/>
					<ServerWorkloads
						server={server}
						containers={containers}
						hostApps={hostApps}
						pending={workloadsPending}
						error={workloadsError}
						partialError={workloadsPartialError}
						canViewContainers={canViewContainers}
						canManageContainers={canManageContainers}
						canManageApps={canManageApps}
						onViewAllContainers={onOpenContainers}
						onRetry={onRetryWorkloads}
					/>
				</div>

				<div className="flex min-w-0 flex-col gap-4">
					<ServerAttention
						server={server}
						alerts={alerts}
						healthChecks={healthChecks}
						backupRecords={backupRecords}
						containers={containers}
						pending={attentionPending}
						error={attentionError}
						failures={attentionFailures}
						canManageBackups={canManageBackups}
						canViewHealth={canViewHealth}
						canViewAlerts={canViewAlerts}
						backupPending={backupPending}
						onRetryBackup={onRetryBackup}
						onReviewUpdates={onReviewUpdates ?? onOpenContainers}
						onRetry={onRetryAttention}
					/>
					<ServerUpNext
						server={server}
						policies={backupPolicies}
						blackouts={blackouts}
						backupRecords={backupRecords}
						pending={upNextPending}
						error={upNextError}
						failures={upNextFailures}
						canViewBackups={canViewBackups}
						onRetry={onRetryUpNext}
					/>
					<ServerFacts
						server={server}
						latestMetric={metrics[metrics.length - 1]}
						healthChecks={healthChecks}
						canManageServers={canManageServers}
					/>
				</div>
			</div>
		</div>
	);
}
