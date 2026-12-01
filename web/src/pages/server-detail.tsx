import { useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Search } from "lucide-react";
import { PolicyDialog } from "@/components/backups/policy-dialog";
import { AppSheet } from "@/components/apps/app-sheet";
import { AgentUpdateDialog } from "@/components/server/agent-update-dialogs";
import { ImageUpdatesDialog } from "@/components/server/image-updates-dialogs";
import { ContainerTable } from "@/components/server/container-table";
import { HostAppsTable } from "@/components/server/host-apps-table";
import { HostBackupsCard } from "@/components/server/host-backups-card";
import { HostNotice } from "@/components/server/host-notice";
import { HostProcessesTable } from "@/components/server/host-processes-table";
import { ServerHeader } from "@/components/server/server-header";
import { ServerOverview } from "@/components/server/server-overview";
import {
	BackupsTabState,
	NetworkProxyTabState,
	ProcessesTabState,
	ServerOfflineBanner,
	StorageTabState,
} from "@/components/server/server-tab-states";
import { ServerTabs, type ServerTabKey } from "@/components/server/server-tabs";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { QueryState } from "@/components/ui/query-state";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { CreateVolumeDialog } from "@/components/volumes/create-volume-dialog";
import { useAlertRules } from "@/hooks/use-alerts";
import { useBackupPolicies, useBackupRecords, useTriggerBackup } from "@/hooks/use-backups";
import { useCollection } from "@/hooks/use-collection";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useHostApps, useHostProcesses } from "@/hooks/use-host-inventory";
import { useImagesList } from "@/hooks/use-images";
import { useHasCapability, useCapabilities, useIsSuperuser } from "@/hooks/use-permissions";
import { useProxyInstances, useProxyRoutes } from "@/hooks/use-proxies";
import { useRealtime } from "@/hooks/use-realtime";
import { useServers } from "@/hooks/use-servers";
import { useServerMetrics, type TimeRange } from "@/hooks/use-server-metrics";
import {
	getSettingValue,
	useAgentUpdatePlan,
	useBlackoutWindows,
	useSettings,
} from "@/hooks/use-settings";
import {
	CONTAINER_SORT_FIELDS,
	statusOptions,
	type SortDir,
	type SortKey,
} from "@/lib/container-constants";
import { FAILURE_MESSAGES, type SourceFailure } from "@/lib/overview";
import { andFilters, containsAnyFilter, eqFilter } from "@/lib/pocketbase-filters";
import { getVisibleServerTabs } from "@/lib/server-tabs";
import type { ContainerRecord, HostAppRecord, VolumeRecord } from "@/types/pocketbase";

const EMPTY_LIST: never[] = [];

export default function ServerDetailPage() {
	const { id } = useParams();
	const [searchParams, setSearchParams] = useSearchParams();
	const requestedTab = (searchParams.get("tab") ?? "overview") as ServerTabKey;
	const [range, setRange] = useState<TimeRange>("24h");
	const [containersPage, setContainersPage] = useState(1);
	const [containerSortKey, setContainerSortKey] = useState<SortKey>("name");
	const [containerSortDir, setContainerSortDir] = useState<SortDir>("asc");
	const [containerSearch, setContainerSearch] = useState("");
	const [containerStatus, setContainerStatus] = useState("all");
	const [agentDialogOpen, setAgentDialogOpen] = useState(false);
	const [updatesDialogOpen, setUpdatesDialogOpen] = useState(false);
	const [volumeDialogOpen, setVolumeDialogOpen] = useState(false);
	const [policyDialogOpen, setPolicyDialogOpen] = useState(false);
	const [selectedApp, setSelectedApp] = useState<HostAppRecord | null>(null);
	const [sheetAppIds, setSheetAppIds] = useState<string[] | null>(null);
	const [prevId, setPrevId] = useState(id);

	if (id !== prevId) {
		setPrevId(id);
		setContainersPage(1);
		setAgentDialogOpen(false);
		setUpdatesDialogOpen(false);
		setVolumeDialogOpen(false);
		setPolicyDialogOpen(false);
		setSelectedApp(null);
		setSheetAppIds(null);
	}

	const capabilities = useCapabilities();
	const isSuperuser = useIsSuperuser();
	const canViewServers = useHasCapability("servers.view");
	const canViewHost = useHasCapability("host.apps.view");
	const canManageApps = useHasCapability("host.apps.manage");
	const canViewContainers = useHasCapability("containers.view");
	const canManageContainers = useHasCapability("containers.manage");
	const canViewAlerts = useHasCapability("alerts.view");
	const canViewHealth = useHasCapability("health.view");
	const canViewBackups = useHasCapability("backups.view");
	const canManageBackups = useHasCapability("backups.manage");
	const canViewProxies = useHasCapability("proxies.view");
	const canViewVolumes = useHasCapability("volumes.view");
	const canManageVolumes = useHasCapability("volumes.manage");
	const canViewImages = useHasCapability("images.view");
	const canManageServers = useHasCapability("servers.manage");
	const canManageSettings = useHasCapability("settings.manage");
	const canViewEvents = useHasCapability("events.view");

	const serversQuery = useServers(canViewServers, canManageServers ? undefined : 15_000);
	const server = useMemo(
		() => (serversQuery.data ?? []).find((item) => item.id === id),
		[serversQuery.data, id],
	);
	const loadingServer =
		canViewServers && (serversQuery.isLoading || (serversQuery.isPending && !server));

	const hostOnly = server?.orchestrator === "none";
	const viewScope = server?.view_scope || "auto";
	const showHost = canViewHost && viewScope !== "docker";
	const showContainers =
		canViewContainers && viewScope !== "server" && !(viewScope === "auto" && hostOnly);
	const visibleTabKeys = getVisibleServerTabs(capabilities, isSuperuser, viewScope, hostOnly).map(
		(tab) => tab.key,
	);
	const effectiveTab: ServerTabKey = visibleTabKeys.includes(requestedTab)
		? requestedTab
		: "overview";
	const isOffline = server?.status === "offline";

	function handleTabChange(next: ServerTabKey) {
		setSearchParams(
			(prev) => {
				const params = new URLSearchParams(prev);
				if (next === "overview") {
					params.delete("tab");
				} else {
					params.set("tab", next);
				}
				return params;
			},
			{ replace: true },
		);
	}

	const metricsQuery = useServerMetrics(id, range, canViewServers);
	const overviewContainersQuery = useCollection("containers", {
		perPage: 500,
		filter: eqFilter("server", id),
		sort: "-current_cpu",
		enabled: showContainers && !!id,
	});
	const containersResultQuery = useCollection("containers", {
		page: containersPage,
		perPage: 25,
		filter: andFilters([
			eqFilter("server", id),
			containsAnyFilter(["name", "image"], containerSearch),
			containerStatus !== "all" ? eqFilter("status", containerStatus) : "",
		]),
		sort: `${containerSortDir === "desc" ? "-" : ""}${CONTAINER_SORT_FIELDS[containerSortKey]}`,
		enabled: effectiveTab === "containers" && showContainers && !!id,
	});

	const hostAppsQuery = useHostApps(id, showHost);
	const hostProcessesQuery = useHostProcesses(id, showHost);
	const alertsQuery = useAlertRules(undefined, canViewAlerts && !!id, 30_000);
	const healthQuery = useHealthChecks(id, 30_000, canViewHealth && !!id);
	const policiesQuery = useBackupPolicies(id, canViewBackups && !!id, 30_000);
	const backupRecordsQuery = useBackupRecords(undefined, id, 15_000, canViewBackups && !!id);
	const blackoutsQuery = useBlackoutWindows(canViewAlerts && !!id, 60_000);
	const proxyInstancesQuery = useProxyInstances({
		server: id,
		perPage: 50,
		enabled: effectiveTab === "network" && canViewProxies && !!id,
	});
	const proxyRoutesQuery = useProxyRoutes({
		server: id,
		perPage: 50,
		enabled: effectiveTab === "network" && canViewProxies && !!id,
	});
	const volumesQuery = useCollection("volumes", {
		perPage: 200,
		filter: eqFilter("server", id),
		enabled:
			(effectiveTab === "storage" || effectiveTab === "backups") &&
			(canViewVolumes || canViewBackups) &&
			!!id,
	});
	const imagesQuery = useImagesList(effectiveTab === "storage" && canViewImages);
	const settingsQuery = useSettings(effectiveTab === "backups" && isSuperuser);
	const agentPlan = useAgentUpdatePlan(id, canManageSettings && !!id);
	const triggerBackup = useTriggerBackup();

	useRealtime("servers", undefined, canManageServers);
	useRealtime("server_metrics_raw", 3000, canViewServers);
	useRealtime("containers", undefined, showContainers);

	const hostApps = hostAppsQuery.data;
	const hostProcesses = hostProcessesQuery.data;
	const overviewContainers = (overviewContainersQuery.data?.items ??
		EMPTY_LIST) as ContainerRecord[];
	const containers = (containersResultQuery.data?.items ?? EMPTY_LIST) as ContainerRecord[];
	const metrics = metricsQuery.data ?? EMPTY_LIST;
	const alerts = alertsQuery.data ?? EMPTY_LIST;
	const healthChecks = healthQuery.data ?? EMPTY_LIST;
	const backupPolicies = policiesQuery.data ?? EMPTY_LIST;
	const backupRecords = backupRecordsQuery.data ?? EMPTY_LIST;
	const blackouts = blackoutsQuery.data ?? EMPTY_LIST;
	const volumes = (volumesQuery.data?.items ?? EMPTY_LIST) as VolumeRecord[];
	const serverImages = useMemo(
		() => (imagesQuery.data ?? EMPTY_LIST).filter((image) => image.server === id),
		[imagesQuery.data, id],
	);

	const liveSheetApps = useMemo(() => {
		if (!sheetAppIds) return hostApps;
		const allowed = new Set(sheetAppIds);
		return hostApps.filter((a) => allowed.has(a.id));
	}, [hostApps, sheetAppIds]);

	const s3Missing = useMemo(() => {
		if (!isSuperuser || !settingsQuery.data) return [];
		const missing: string[] = [];
		if (!getSettingValue(settingsQuery.data, "s3_endpoint").trim()) missing.push("s3_endpoint");
		if (!getSettingValue(settingsQuery.data, "s3_access_key").trim()) missing.push("s3_access_key");
		return missing;
	}, [isSuperuser, settingsQuery.data]);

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

	const containersPending = showContainers && Boolean(overviewContainersQuery.isPending);
	const appsPending = showHost && Boolean(hostAppsQuery.isPending);
	const workloadsPending = containersPending || appsPending;
	const containersErr =
		showContainers && Boolean(overviewContainersQuery.isError) && overviewContainers.length === 0;
	const appsErr = showHost && Boolean(hostAppsQuery.isError) && hostApps.length === 0;
	const workloadsError =
		(showContainers && showHost && containersErr && appsErr) ||
		(showContainers && !showHost && containersErr) ||
		(!showContainers && showHost && appsErr);
	const workloadsPartialError =
		!workloadsError && (containersErr || appsErr)
			? containersErr
				? "Containers couldn't load · showing host apps only"
				: "Host apps couldn't load · showing containers only"
			: undefined;

	const attentionFailures: SourceFailure[] = [];
	if (canViewAlerts && alertsQuery.isError && alertsQuery.data === undefined) {
		attentionFailures.push({ source: "alerts", message: FAILURE_MESSAGES.alerts });
	}
	if (canViewHealth && healthQuery.isError && healthQuery.data === undefined) {
		attentionFailures.push({ source: "health", message: FAILURE_MESSAGES.health });
	}
	if (canViewBackups && backupRecordsQuery.isError && backupRecordsQuery.data === undefined) {
		attentionFailures.push({ source: "backups", message: FAILURE_MESSAGES.backups });
	}
	const attentionPending =
		(canViewAlerts && Boolean(alertsQuery.isPending)) ||
		(canViewHealth && Boolean(healthQuery.isPending)) ||
		(canViewBackups && Boolean(backupRecordsQuery.isPending));
	const attentionActiveCount =
		(canViewAlerts ? 1 : 0) + (canViewHealth ? 1 : 0) + (canViewBackups ? 1 : 0);
	const attentionError =
		attentionActiveCount > 0 && attentionFailures.length === attentionActiveCount;

	const upNextFailures: SourceFailure[] = [];
	if (canViewBackups && policiesQuery.isError && policiesQuery.data === undefined) {
		upNextFailures.push({ source: "policies", message: FAILURE_MESSAGES.policies });
	}
	if (canViewAlerts && blackoutsQuery.isError && blackoutsQuery.data === undefined) {
		upNextFailures.push({ source: "blackouts", message: FAILURE_MESSAGES.blackouts });
	}
	const upNextPending =
		(canViewBackups && Boolean(policiesQuery.isPending)) ||
		(canViewAlerts && Boolean(blackoutsQuery.isPending));
	const upNextActiveCount = (canViewBackups ? 1 : 0) + (canViewAlerts ? 1 : 0);
	const upNextError = upNextActiveCount > 0 && upNextFailures.length === upNextActiveCount;

	const processesPending = Boolean(hostProcessesQuery.isPending);
	const processesError = Boolean(hostProcessesQuery.isError) && hostProcesses.length === 0;

	const networkPending =
		canViewProxies &&
		(Boolean(proxyInstancesQuery.isPending) || Boolean(proxyRoutesQuery.isPending));
	const networkError =
		canViewProxies && Boolean(proxyInstancesQuery.isError) && Boolean(proxyRoutesQuery.isError);

	const storagePending =
		(canViewVolumes && Boolean(volumesQuery.isPending)) ||
		(canViewImages && Boolean(imagesQuery.isPending));
	const storageActiveCount = (canViewVolumes ? 1 : 0) + (canViewImages ? 1 : 0);
	const volumesFailed =
		canViewVolumes && Boolean(volumesQuery.isError) && volumesQuery.data === undefined;
	const imagesFailed =
		canViewImages && Boolean(imagesQuery.isError) && imagesQuery.data === undefined;
	const storageError =
		storageActiveCount > 0 &&
		(!canViewVolumes || volumesFailed) &&
		(!canViewImages || imagesFailed);

	const backupsPending =
		canViewBackups &&
		(Boolean(policiesQuery.isPending) ||
			Boolean(backupRecordsQuery.isPending) ||
			Boolean(volumesQuery.isPending) ||
			(isSuperuser && Boolean(settingsQuery.isPending)));
	const backupsError =
		canViewBackups &&
		Boolean(policiesQuery.isError) &&
		policiesQuery.data === undefined &&
		Boolean(backupRecordsQuery.isError) &&
		backupRecordsQuery.data === undefined;

	return (
		<div className="flex flex-col gap-6">
			{loadingServer ? (
				<div className="flex flex-col gap-3">
					<Skeleton className="h-8 w-56" />
					<Skeleton className="h-4 w-80" />
				</div>
			) : !server ? (
				<QueryState
					variant="error"
					title="Couldn't load server"
					description="This server wasn't found or the manager didn't answer."
					onRetry={() => void serversQuery.refetch()}
					framed
				/>
			) : (
				<ServerHeader
					server={server}
					agentTargetVersion={agentTargetVersion}
					onUpdateAgent={() => setAgentDialogOpen(true)}
				/>
			)}

			{server && isOffline ? (
				<ServerOfflineBanner server={server} canViewEvents={canViewEvents} />
			) : null}

			<ServerTabs
				serverID={id ?? ""}
				viewScope={server?.view_scope}
				hostOnly={hostOnly}
				active={effectiveTab}
				onChange={handleTabChange}
			/>

			{effectiveTab === "overview" && server ? (
				<ServerOverview
					server={server}
					metrics={metrics}
					metricsPending={Boolean(metricsQuery.isPending)}
					metricsError={Boolean(metricsQuery.isError)}
					range={range}
					onRangeChange={setRange}
					onRetryMetrics={() => void metricsQuery.refetch()}
					containers={overviewContainers}
					hostApps={hostApps}
					workloadsPending={workloadsPending}
					workloadsError={workloadsError}
					workloadsPartialError={workloadsPartialError}
					onRetryWorkloads={() => {
						void overviewContainersQuery.refetch();
						void hostAppsQuery.refetch?.();
					}}
					alerts={alerts}
					healthChecks={healthChecks}
					backupPolicies={backupPolicies}
					backupRecords={backupRecords}
					blackouts={blackouts}
					attentionPending={attentionPending}
					attentionError={attentionError}
					attentionFailures={attentionFailures}
					onRetryAttention={() => {
						void alertsQuery.refetch();
						void healthQuery.refetch();
						void backupRecordsQuery.refetch();
					}}
					upNextPending={upNextPending}
					upNextError={upNextError}
					upNextFailures={upNextFailures}
					onRetryUpNext={() => {
						void policiesQuery.refetch();
						void blackoutsQuery.refetch();
					}}
					backupPending={triggerBackup.isPending}
					onRetryBackup={(policyId) => triggerBackup.mutate(policyId)}
					onOpenContainers={() => handleTabChange("containers")}
					onReviewUpdates={() => setUpdatesDialogOpen(true)}
					canViewContainers={showContainers}
					canManageContainers={canManageContainers}
					canManageApps={canManageApps}
					canViewBackups={canViewBackups}
					canManageBackups={canManageBackups}
					canViewHealth={canViewHealth}
					canViewAlerts={canViewAlerts}
					canManageServers={canManageServers}
				/>
			) : null}

			{effectiveTab === "apps" && showHost ? (
				<div className="flex flex-col gap-4">
					{hostOnly ? <HostNotice /> : null}
					<HostAppsTable
						apps={hostApps}
						isLoading={hostAppsQuery.isLoading}
						serverID={id}
						serverOnline={!isOffline}
						healthChecks={healthChecks}
						backupPolicies={backupPolicies}
						volumes={volumes}
						onSelectApp={(app, filteredList) => {
							setSheetAppIds(filteredList.map((a) => a.id));
							setSelectedApp(app);
						}}
					/>
					<AppSheet
						open={selectedApp !== null}
						onOpenChange={(nextOpen) => {
							if (!nextOpen) {
								setSelectedApp(null);
								setSheetAppIds(null);
							}
						}}
						apps={liveSheetApps}
						selectedApp={selectedApp}
						onSelectApp={setSelectedApp}
						serverNameMap={
							new Map([[id ?? "", server ? server.name || server.hostname : (id ?? "")]])
						}
						serverOnlineMap={new Map([[id ?? "", !isOffline]])}
						processes={hostProcesses}
						healthChecks={healthChecks}
						backupPolicies={backupPolicies}
						backupRecords={backupRecords}
						volumes={volumes}
					/>
				</div>
			) : null}

			{effectiveTab === "containers" && showContainers ? (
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
							<div className="flex flex-wrap items-center gap-3">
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
								<div className="relative w-full sm:w-64">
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
								isLoading={containersResultQuery.isLoading}
								sortKey={containerSortKey}
								sortDir={containerSortDir}
								onSortChange={handleContainerSort}
								serverStatus={server ? { [server.id]: server.status } : undefined}
							/>
							<PaginationControls
								className="mt-4 flex items-center justify-between gap-3"
								page={containersPage}
								totalPages={containersResultQuery.data?.totalPages ?? 0}
								totalItems={containersResultQuery.data?.totalItems ?? containers.length}
								onPageChange={setContainersPage}
								label="containers"
							/>
						</>
					)}
				</div>
			) : null}

			{effectiveTab === "processes" && showHost ? (
				<div className="flex flex-col gap-4">
					{processesPending ? (
						<ProcessesTabState variant="loading" />
					) : processesError ? (
						<ProcessesTabState
							variant="error"
							failureCount={hostProcessesQuery.failureCount || 1}
							onRetry={() => void hostProcessesQuery.refetch?.()}
						/>
					) : isOffline ? (
						<ProcessesTabState variant="offline" server={server}>
							<HostProcessesTable processes={hostProcesses} isLoading={false} limit={5} />
						</ProcessesTabState>
					) : hostProcesses.length === 0 ? (
						<ProcessesTabState
							variant="empty"
							server={server}
							onUpdateAgent={
								canManageSettings && agentTargetVersion ? () => setAgentDialogOpen(true) : undefined
							}
						/>
					) : (
						<>
							<div>
								<h2 className="text-base font-semibold">Top processes</h2>
								<p className="text-sm text-muted-foreground">{hostProcesses.length} processes</p>
							</div>
							<HostProcessesTable processes={hostProcesses} isLoading={false} limit={5} />
						</>
					)}
				</div>
			) : null}

			{effectiveTab === "network" ? (
				networkPending ? (
					<NetworkProxyTabState variant="loading" />
				) : networkError ? (
					<NetworkProxyTabState
						variant="error"
						onRetry={() => {
							void proxyInstancesQuery.refetch();
							void proxyRoutesQuery.refetch();
						}}
					/>
				) : isOffline ? (
					<NetworkProxyTabState
						variant="offline"
						server={server}
						routes={proxyRoutesQuery.data?.items ?? []}
						totalRoutes={proxyRoutesQuery.data?.totalItems ?? 0}
					/>
				) : (
					<NetworkProxyTabState variant="empty" />
				)
			) : null}

			{effectiveTab === "storage" ? (
				storagePending ? (
					<StorageTabState variant="loading" />
				) : storageError ? (
					<StorageTabState
						variant="error"
						errorTitle="Couldn't load storage"
						images={serverImages}
						errorMessage={
							(volumesQuery.error as Error | null)?.message ||
							(imagesQuery.error as Error | null)?.message
						}
						onRetry={() => {
							void volumesQuery.refetch();
							void imagesQuery.refetch();
						}}
					/>
				) : isOffline ? (
					<StorageTabState variant="offline" server={server} images={serverImages} />
				) : (
					<StorageTabState
						variant="empty"
						canManageVolumes={canManageVolumes}
						onNewVolume={() => setVolumeDialogOpen(true)}
					/>
				)
			) : null}

			{effectiveTab === "backups" ? (
				backupsPending ? (
					<BackupsTabState variant="loading" />
				) : backupsError ? (
					<BackupsTabState
						variant="error"
						onRetry={() => {
							void policiesQuery.refetch();
							void backupRecordsQuery.refetch();
						}}
					/>
				) : isOffline ? (
					<BackupsTabState
						variant="offline"
						server={server}
						policies={backupPolicies}
						records={backupRecords}
					/>
				) : backupPolicies.length === 0 && backupRecords.length === 0 ? (
					s3Missing.length > 0 ? (
						<BackupsTabState variant="error" s3Missing={s3Missing} />
					) : (
						<BackupsTabState
							variant="empty"
							volumes={volumes}
							containers={overviewContainers}
							canManageBackups={canManageBackups}
							onNewPolicy={() => setPolicyDialogOpen(true)}
						/>
					)
				) : (
					<div className="flex flex-col gap-4">
						<HostBackupsCard serverID={id ?? ""} />
					</div>
				)
			) : null}

			{server ? (
				<>
					<AgentUpdateDialog
						key={server.id}
						open={agentDialogOpen}
						onOpenChange={setAgentDialogOpen}
						server={server}
					/>
					<ImageUpdatesDialog
						key={`updates-${server.id}`}
						open={updatesDialogOpen}
						onOpenChange={setUpdatesDialogOpen}
						server={server}
						containers={overviewContainers}
						canManageContainers={canManageContainers}
					/>
					<CreateVolumeDialog
						open={volumeDialogOpen}
						onOpenChange={setVolumeDialogOpen}
						serverID={server.id}
					/>
					<PolicyDialog
						open={policyDialogOpen}
						onOpenChange={setPolicyDialogOpen}
						serverID={server.id}
						volumes={volumes}
						hostApps={hostApps}
					/>
				</>
			) : null}
		</div>
	);
}
