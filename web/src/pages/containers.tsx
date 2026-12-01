import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowDownUp, Plus, Search } from "lucide-react";
import { ContainerSheet } from "@/components/container/container-sheet";
import { ContainerTable } from "@/components/server/container-table";
import { FleetTabs } from "@/components/servers/fleet-tabs";
import { ServerFilterSelect } from "@/components/server-filter-select";
import { TagFilterSelect } from "@/components/tag-filter-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { PerPageSelector } from "@/components/ui/per-page-selector";
import { QueryState } from "@/components/ui/query-state";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useCollection } from "@/hooks/use-collection";
import { useBackupPolicies } from "@/hooks/use-backups";
import { useContainerSummary } from "@/hooks/use-containers";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useHostAppSummary } from "@/hooks/use-host-inventory";
import { useImagesList } from "@/hooks/use-images";
import { useListFilters } from "@/hooks/use-list-filters";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { useServers } from "@/hooks/use-servers";
import {
	CONTAINER_SORT_DROPDOWN,
	CONTAINER_SORT_FIELDS,
	type SortDir,
	type SortKey,
} from "@/lib/container-constants";
import { andFilters, containsFilter } from "@/lib/pocketbase-filters";
import type { ContainerRecord } from "@/types/pocketbase";

export default function ContainersPage() {
	const { filters, setSearch, setPage, setPerPage, setSort, setCustom, pbOptions } = useListFilters(
		{
			defaultSort: "status",
			searchFields: ["name", "image"],
			customFilters: { status: "status", server: "server" },
		},
	);

	const [searchParams, setSearchParams] = useSearchParams();
	const [selectedSheetContainer, setSelectedSheetContainer] = useState<ContainerRecord | null>(
		null,
	);
	const tagValue = searchParams.get("tag") ?? "all";

	function setTagFilter(value: string) {
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				if (value === "all") {
					next.delete("tag");
				} else {
					next.set("tag", value);
				}
				next.delete("page");
				return next;
			},
			{ replace: true },
		);
	}

	const tagFilter = tagValue !== "all" ? containsFilter("tags", tagValue) : "";
	const mergedFilter = andFilters([pbOptions.filter, tagFilter]);
	const finalOptions = { ...pbOptions, filter: mergedFilter };

	const canViewContainers = useHasCapability("containers.view");
	const canManageContainers = useHasCapability("containers.manage");
	const canViewServers = useHasCapability("servers.view");
	const canManageServers = useHasCapability("servers.manage");
	const canViewApps = useHasCapability("host.apps.view");
	const canViewImages = useHasCapability("images.view");
	const canViewHealth = useHasCapability("health.view");
	const canViewBackups = useHasCapability("backups.view");

	const {
		data: containersResult,
		isLoading,
		isError,
		refetch,
	} = useCollection("containers", {
		...finalOptions,
		enabled: canViewContainers,
	});
	const containerSummary = useContainerSummary(canViewContainers);
	const hostAppSummary = useHostAppSummary(canViewApps);
	const imagesQuery = useImagesList(canViewImages);
	const healthChecksQuery = useHealthChecks(undefined, 30_000, canViewHealth);
	const backupPoliciesQuery = useBackupPolicies(undefined, canViewBackups);

	useRealtime("containers", undefined, canViewContainers);

	const { data: serversData } = useServers(canViewServers);
	const fleetSubtitle = useMemo(() => {
		if (!serversData) return "Loading your fleet";
		if (serversData.length === 0) return "No servers enrolled yet";
		const onlineCount = serversData.filter((s) => s.status === "online").length;
		const hostOnlyCount = serversData.filter((s) => s.orchestrator === "none").length;
		const parts = [
			`${serversData.length} ${serversData.length === 1 ? "server" : "servers"}`,
			onlineCount === serversData.length ? "all online" : `${onlineCount} online`,
		];
		if (hostOnlyCount > 0) {
			parts.push(`${hostOnlyCount} runs host apps only`);
		}
		return parts.join(" · ");
	}, [serversData]);
	const { serverStatus, serverNames, serverNameMap, serverOnlineMap } = useMemo(() => {
		const status: Record<string, string> = {};
		const names: Record<string, string> = {};
		const nameMap = new Map<string, string>();
		const onlineMap = new Map<string, boolean>();
		for (const server of serversData ?? []) {
			status[server.id] = server.status;
			names[server.id] = server.name;
			nameMap.set(server.id, server.name);
			onlineMap.set(server.id, server.status !== "offline");
		}
		return {
			serverStatus: status,
			serverNames: names,
			serverNameMap: nameMap,
			serverOnlineMap: onlineMap,
		};
	}, [serversData]);

	const containers = (containersResult?.items ?? []) as ContainerRecord[];
	const totalContainers = containersResult?.totalItems ?? 0;
	const statusFilter = filters.custom.status ?? "all";

	const rawSort = filters.sort;
	const isDesc = rawSort.startsWith("-");
	const sortField = isDesc ? rawSort.slice(1) : rawSort;
	const sortKey = (Object.entries(CONTAINER_SORT_FIELDS).find(([, v]) => v === sortField)?.[0] ??
		"status") as SortKey;
	const sortDir: SortDir = isDesc ? "desc" : "asc";

	const handleSortChange = (key: SortKey) => {
		const pbField = CONTAINER_SORT_FIELDS[key];
		if (sortKey === key) {
			setSort(sortDir === "asc" ? `-${pbField}` : pbField);
		} else {
			setSort(pbField);
		}
	};

	const dropdownSortValue = CONTAINER_SORT_DROPDOWN.some((o) => o.key === sortKey)
		? sortKey
		: "status";

	return (
		<div className="flex flex-col gap-6">
			<PageHeader
				title="Servers"
				subtitle={fleetSubtitle}
				actions={
					canManageServers ? (
						<Button variant="secondary" className="h-9 gap-2 px-3.5 has-[>svg]:px-3.5" asChild>
							<Link to="/servers/create">
								<Plus className="size-4" />
								Add server
							</Link>
						</Button>
					) : undefined
				}
			/>

			<FleetTabs
				active="containers"
				counts={{
					servers: canViewServers ? serversData?.length : undefined,
					containers: containerSummary.data?.total ?? totalContainers,
					apps: canViewApps ? hostAppSummary.data?.total : undefined,
					images: canViewImages ? imagesQuery.data?.length : undefined,
					healthChecks: canViewHealth ? healthChecksQuery.data?.length : undefined,
					backups: canViewBackups ? backupPoliciesQuery.data?.length : undefined,
				}}
			/>

			<div className="flex flex-wrap items-center gap-2">
				<div className="relative min-w-44 flex-1 sm:w-64 sm:flex-none">
					<Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						placeholder="Search name, image or server"
						className="pl-8"
						value={filters.search}
						onChange={(e) => setSearch(e.target.value)}
					/>
				</div>

				<div className="inline-flex flex-wrap items-center gap-1 rounded-md border bg-card p-0.5">
					{(["all", "running", "exited", "paused", "restarting"] as const).map((status) => (
						<button
							key={status}
							type="button"
							onClick={() => setCustom("status", status)}
							className={`rounded px-2 py-1 text-xs font-medium capitalize transition-colors ${
								statusFilter === status
									? "bg-secondary text-foreground"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							{status === "all" ? "All" : status}
						</button>
					))}
				</div>

				<ServerFilterSelect
					value={filters.custom.server ?? "all"}
					onValueChange={(v) => setCustom("server", v)}
				/>
				<TagFilterSelect resourceType="container" value={tagValue} onValueChange={setTagFilter} />

				<Select value={dropdownSortValue} onValueChange={(v) => handleSortChange(v as SortKey)}>
					<SelectTrigger className="w-auto min-w-[152px] whitespace-nowrap">
						<ArrowDownUp className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" />
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{CONTAINER_SORT_DROPDOWN.map((opt) => (
							<SelectItem key={opt.key} value={opt.key}>
								Sort: {opt.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>

				{canManageContainers && (
					<Button asChild size="sm" className="ml-auto">
						<Link to="/containers/create">
							<Plus className="mr-1.5 h-4 w-4" />
							New container
						</Link>
					</Button>
				)}
			</div>

			{isError ? (
				<QueryState
					variant="error"
					title="Couldn't load containers"
					description="The manager didn't answer."
					onRetry={() => void refetch()}
					framed
				/>
			) : (
				<ContainerTable
					containers={containers}
					isLoading={isLoading}
					showServer
					sortKey={sortKey}
					sortDir={sortDir}
					onSortChange={handleSortChange}
					serverStatus={serverStatus}
					serverNames={serverNames}
					healthChecks={canViewHealth ? healthChecksQuery.data : undefined}
					onSelectContainer={setSelectedSheetContainer}
				/>
			)}

			<div className="flex items-center justify-between">
				<PerPageSelector value={filters.perPage} onChange={setPerPage} />
				<PaginationControls
					page={filters.page}
					totalPages={containersResult?.totalPages ?? 0}
					totalItems={totalContainers}
					onPageChange={setPage}
					label="containers"
				/>
			</div>

			<ContainerSheet
				open={selectedSheetContainer !== null}
				onOpenChange={(nextOpen) => {
					if (!nextOpen) setSelectedSheetContainer(null);
				}}
				containers={containers}
				selectedContainer={selectedSheetContainer}
				onSelectContainer={setSelectedSheetContainer}
				serverNameMap={serverNameMap}
				serverOnlineMap={serverOnlineMap}
				onTagClick={setTagFilter}
			/>
		</div>
	);
}
