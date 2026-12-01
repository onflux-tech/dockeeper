import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { AgentUpdateDialog } from "@/components/server/agent-update-dialogs";
import { ContainerTable } from "@/components/server/container-table";
import { HostAppsTable } from "@/components/server/host-apps-table";
import { HostBackupsCard } from "@/components/server/host-backups-card";
import { HostNotice } from "@/components/server/host-notice";
import { HostProcessesTable } from "@/components/server/host-processes-table";
import { MetricsCharts } from "@/components/server/metrics-charts";
import { ServerHeader } from "@/components/server/server-header";
import { ServerInfo } from "@/components/server/server-info";
import { ServerTabs, type ServerTabKey } from "@/components/server/server-tabs";
import { useCollection } from "@/hooks/use-collection";
import { useHostApps, useHostProcesses } from "@/hooks/use-host-inventory";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { useRecord } from "@/hooks/use-record";
import { useAgentUpdatePlan } from "@/hooks/use-settings";
import { useServerMetrics, type TimeRange } from "@/hooks/use-server-metrics";
import { CONTAINER_SORT_FIELDS, type SortDir, type SortKey } from "@/lib/container-constants";
import { statusOptions } from "@/lib/container-constants";
import { andFilters, containsAnyFilter, eqFilter } from "@/lib/pocketbase-filters";

const timeRangeLabels: Record<TimeRange, string> = {
	"1h": "Last 1 hour",
	"6h": "Last 6 hours",
	"24h": "Last 24 hours",
	"7d": "Last 7 days",
};

export default function ServerDetailPage() {
	const { id } = useParams();
	const [activeTab, setActiveTab] = useState<ServerTabKey>("overview");
	const [range, setRange] = useState<TimeRange>("1h");
	const [containersPage, setContainersPage] = useState(1);
	const [containerSortKey, setContainerSortKey] = useState<SortKey>("name");
	const [containerSortDir, setContainerSortDir] = useState<SortDir>("asc");
	const [containerSearch, setContainerSearch] = useState("");
	const [containerStatus, setContainerStatus] = useState("all");
	const [agentDialogOpen, setAgentDialogOpen] = useState(false);

	const canViewHost = useHasCapability("host.apps.view");
	const canManageSettings = useHasCapability("settings.manage");
	const { data: server, isLoading: loadingServer } = useRecord("servers", id);
	const { data: metricsData, isLoading: loadingMetrics } = useServerMetrics(id, range);
	const { data: containersResult, isLoading: loadingContainers } = useCollection("containers", {
		page: containersPage,
		perPage: 25,
		filter: andFilters([
			eqFilter("server", id),
			containsAnyFilter(["name", "image"], containerSearch),
			containerStatus !== "all" ? eqFilter("status", containerStatus) : "",
		]),
		sort: `${containerSortDir === "desc" ? "-" : ""}${CONTAINER_SORT_FIELDS[containerSortKey]}`,
		enabled: !!id,
	});
	const agentPlan = useAgentUpdatePlan(id, canManageSettings && !!id);

	useRealtime("servers");
	useRealtime("server_metrics_raw");
	useRealtime("containers");

	const hostOnly = server?.orchestrator === "none";
	const viewScope = server?.view_scope || "auto";
	const showHost = canViewHost && viewScope !== "docker";
	const showContainers = viewScope !== "server" && !(viewScope === "auto" && hostOnly);
	const { data: hostApps, isLoading: loadingHostApps } = useHostApps(showHost ? id : undefined);
	const { data: hostProcesses, isLoading: loadingHostProcesses } = useHostProcesses(
		showHost ? id : undefined,
	);

	const hostAppSummary = useMemo(() => {
		const running = hostApps.filter((app) => app.status === "running").length;
		const stopped = hostApps.filter((app) => app.status === "stopped").length;
		const failed = hostApps.filter((app) => app.status === "failed").length;
		const parts = [`${hostApps.length} apps`, `${running} running`];
		if (stopped) parts.push(`${stopped} stopped`);
		if (failed) parts.push(`${failed} failed`);
		return parts.join(" · ");
	}, [hostApps]);

	const containers = containersResult?.items ?? [];
	const metrics = metricsData ?? [];

	function handleContainerSort(key: SortKey) {
		setContainersPage(1);
		if (key === containerSortKey) {
			setContainerSortDir(containerSortDir === "asc" ? "desc" : "asc");
		} else {
			setContainerSortKey(key);
			setContainerSortDir("asc");
		}
	}

	const agentTargetVersion = agentPlan.data?.available ? agentPlan.data.to_version : undefined;

	return (
		<div className="flex flex-col gap-6">
			{loadingServer || !server ? (
				<div className="flex flex-col gap-3">
					<Skeleton className="h-8 w-56" />
					<Skeleton className="h-4 w-80" />
				</div>
			) : (
				<ServerHeader
					server={server}
					agentTargetVersion={agentTargetVersion}
					onUpdateAgent={() => setAgentDialogOpen(true)}
				/>
			)}

			<ServerTabs
				serverID={id ?? ""}
				viewScope={server?.view_scope}
				active={activeTab}
				onChange={setActiveTab}
			/>

			{activeTab === "overview" ? (
				<div className="flex flex-col gap-6">
					<ServerInfo server={server} isLoading={loadingServer} />

					<div className="flex items-center justify-between">
						<h2 className="text-lg font-medium">Metrics</h2>
						<Select value={range} onValueChange={(v) => setRange(v as TimeRange)}>
							<SelectTrigger className="w-44">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{(Object.keys(timeRangeLabels) as TimeRange[]).map((r) => (
									<SelectItem key={r} value={r}>
										{timeRangeLabels[r]}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<MetricsCharts
						key={id}
						data={metrics}
						range={range}
						isLoading={loadingMetrics}
						serverId={id ?? ""}
					/>
				</div>
			) : null}

			{activeTab === "apps" && showHost ? (
				<div className="flex flex-col gap-4">
					{hostOnly ? <HostNotice /> : null}
					<HostAppsTable
						apps={hostApps}
						isLoading={loadingHostApps}
						serverID={id}
						serverOnline={server?.status === "online"}
						limit={6}
						title="Applications"
						subtitle={hostAppSummary}
						action={
							<Button
								variant="ghost"
								size="sm"
								className="text-primary hover:text-primary/80"
								asChild
							>
								<Link to={`/apps?server=${id}`}>View all</Link>
							</Button>
						}
					/>
				</div>
			) : null}

			{activeTab === "containers" && showContainers ? (
				<div className="flex flex-col gap-4">
					{hostOnly ? (
						<div className="rounded-md border border-dashed p-8 text-center">
							<p className="text-sm font-medium">No container runtime</p>
							<p className="mt-1 text-sm text-muted-foreground">
								Docker is not available on this server. Check the Apps tab for systemd units, PM2
								applications and processes.
							</p>
						</div>
					) : (
						<>
							<div className="flex items-center gap-3">
								<Select
									value={containerStatus}
									onValueChange={(value) => {
										setContainerStatus(value);
										setContainersPage(1);
									}}
								>
									<SelectTrigger className="w-36">
										<SelectValue placeholder="Status" />
									</SelectTrigger>
									<SelectContent>
										{statusOptions.map((s) => (
											<SelectItem key={s} value={s}>
												{s === "all" ? "All statuses" : s}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<div className="relative w-64">
									<Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
									<Input
										placeholder="Search containers..."
										className="pl-8"
										value={containerSearch}
										onChange={(e) => {
											setContainerSearch(e.target.value);
											setContainersPage(1);
										}}
									/>
								</div>
							</div>
							<ContainerTable
								containers={containers}
								isLoading={loadingContainers}
								sortKey={containerSortKey}
								sortDir={containerSortDir}
								onSortChange={handleContainerSort}
								serverStatus={server ? { [server.id]: server.status } : undefined}
							/>
							<PaginationControls
								className="mt-4 flex items-center justify-between gap-3"
								page={containersPage}
								totalPages={containersResult?.totalPages ?? 0}
								totalItems={containersResult?.totalItems ?? containers.length}
								onPageChange={setContainersPage}
								label="containers"
							/>
						</>
					)}
				</div>
			) : null}

			{activeTab === "processes" && showHost ? (
				<div className="flex flex-col gap-4">
					<div>
						<h2 className="text-base font-semibold">Top processes</h2>
						<p className="text-sm text-muted-foreground">{hostProcesses.length} processes</p>
					</div>
					<HostProcessesTable
						processes={hostProcesses}
						isLoading={loadingHostProcesses}
						limit={5}
					/>
				</div>
			) : null}

			{activeTab === "network" ? (
				<div className="rounded-md border border-dashed p-8 text-center">
					<p className="text-sm font-medium">No network routes yet</p>
					<p className="mt-1 text-sm text-muted-foreground">
						Traefik routes and proxies of this server show up here.
					</p>
				</div>
			) : null}

			{activeTab === "storage" ? (
				<div className="rounded-md border border-dashed p-8 text-center">
					<p className="text-sm font-medium">No storage yet</p>
					<p className="mt-1 text-sm text-muted-foreground">
						Volumes and Docker storage of this server show up here.
					</p>
				</div>
			) : null}

			{activeTab === "backups" ? (
				<div className="flex flex-col gap-4">
					<HostBackupsCard serverID={id ?? ""} />
				</div>
			) : null}

			{server ? (
				<AgentUpdateDialog
					open={agentDialogOpen}
					onOpenChange={setAgentDialogOpen}
					server={server}
				/>
			) : null}
		</div>
	);
}
