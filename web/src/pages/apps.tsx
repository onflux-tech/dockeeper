import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
	CheckCircle2,
	CirclePause,
	CircleX,
	Cog,
	Hexagon,
	Info,
	LayoutGrid,
	Lock,
	Plus,
	RotateCw,
	Search,
	Terminal,
} from "lucide-react";
import { AppSheet } from "@/components/apps/app-sheet";
import { HostActionsMenu } from "@/components/server/host-actions-menu";
import { FleetTabs } from "@/components/servers/fleet-tabs";
import { Badge } from "@/components/ui/badge";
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
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useBackupPolicies, useBackupRecords } from "@/hooks/use-backups";
import { useCollection } from "@/hooks/use-collection";
import { useContainerSummary } from "@/hooks/use-containers";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useHostProcesses } from "@/hooks/use-host-inventory";
import { useImagesList } from "@/hooks/use-images";
import { useListFilters } from "@/hooks/use-list-filters";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { useServers } from "@/hooks/use-servers";
import { appSourceSubtitle, formatAppPorts, matchAppHealthChecks } from "@/lib/apps";
import { formatBytes, formatUptime } from "@/lib/format";
import { andFilters, containsAnyFilter, eqFilter } from "@/lib/pocketbase-filters";
import { cn } from "@/lib/utils";
import type { HostAppRecord } from "@/types/pocketbase";

const sourceOptions = ["all", "systemd", "pm2", "process"] as const;

function SourceIcon({ source }: { source: HostAppRecord["source"] }) {
	if (source === "pm2") return <Hexagon className="h-4 w-4 text-muted-foreground" />;
	if (source === "systemd") return <Cog className="h-4 w-4 text-muted-foreground" />;
	return <Terminal className="h-4 w-4 text-muted-foreground" />;
}

export default function AppsPage() {
	const { filters, setSearch, setPage, setPerPage, setCustom, pbOptions } = useListFilters({
		defaultSort: "name",
		searchFields: ["name", "unit", "pm_id"],
		customFilters: { server: "server", source: "source", status: "status" },
	});

	const searchRef = useRef<HTMLInputElement>(null);
	const [selectedApp, setSelectedApp] = useState<HostAppRecord | null>(null);

	const canViewServers = useHasCapability("servers.view");
	const canManageServers = useHasCapability("servers.manage");
	const canViewContainers = useHasCapability("containers.view");
	const canViewApps = useHasCapability("host.apps.view");
	const canViewImages = useHasCapability("images.view");
	const canViewHealth = useHasCapability("health.view");
	const canViewBackups = useHasCapability("backups.view");

	const serversQuery = useServers(canViewServers, canManageServers ? undefined : 15_000);
	const containerSummary = useContainerSummary(canViewContainers);
	const imagesQuery = useImagesList(canViewImages);
	const healthQuery = useHealthChecks(undefined, 30_000, canViewHealth);
	const policiesQuery = useBackupPolicies(undefined, canViewBackups);
	const backupRecordsQuery = useBackupRecords(
		selectedApp ? undefined : undefined,
		selectedApp?.server,
		15_000,
		canViewBackups && !!selectedApp,
	);
	const processesQuery = useHostProcesses(selectedApp?.server, !!selectedApp);

	useRealtime("host_apps", undefined, canViewApps);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "/") return;
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
			e.preventDefault();
			searchRef.current?.focus();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	const servers = useMemo(() => serversQuery.data ?? [], [serversQuery.data]);
	const serverNames = useMemo(() => {
		const map = new Map<string, string>();
		for (const server of servers) {
			map.set(server.id, server.name || server.hostname);
		}
		return map;
	}, [servers]);

	const onlineServers = useMemo(() => {
		const map = new Map<string, boolean>();
		for (const server of servers) {
			map.set(server.id, server.status === "online");
		}
		return map;
	}, [servers]);

	const dockerScopedServers = useMemo(
		() => servers.filter((server) => server.view_scope === "docker"),
		[servers],
	);

	const serverScopeFilter = andFilters(
		dockerScopedServers.map((server) => `server != '${server.id}'`),
	);
	const listFilter = andFilters([pbOptions.filter, serverScopeFilter]);

	const {
		data: appsResult,
		isLoading,
		isError,
		refetch,
	} = useCollection("host_apps", {
		...pbOptions,
		filter: listFilter,
		enabled: canViewApps,
	});

	const baseFilter = andFilters([
		containsAnyFilter(["name", "unit", "pm_id"], filters.search || undefined),
		eqFilter("server", filters.custom.server === "all" ? undefined : filters.custom.server),
		eqFilter("source", filters.custom.source === "all" ? undefined : filters.custom.source),
		serverScopeFilter,
	]);
	const statusCount = (status?: string) => ({
		perPage: 1,
		filter: status ? andFilters([baseFilter, eqFilter("status", status)]) : baseFilter,
		requestKey: null,
		enabled: canViewApps,
	});
	const { data: allCountResult } = useCollection("host_apps", statusCount());
	const { data: runningResult } = useCollection("host_apps", statusCount("running"));
	const { data: stoppedResult } = useCollection("host_apps", statusCount("stopped"));
	const { data: failedResult } = useCollection("host_apps", statusCount("failed"));

	const apps = appsResult?.items ?? [];
	const totalApps = appsResult?.totalItems ?? apps.length;
	const allCount = allCountResult?.totalItems ?? totalApps;
	const healthChecks = healthQuery.data ?? [];
	const backupPolicies = policiesQuery.data ?? [];
	const backupRecords = backupRecordsQuery.data ?? [];

	const fleetSubtitle = useMemo(() => {
		if (servers.length === 0) return "systemd units, PM2 processes and listening services.";
		const onlineCount = servers.filter((s) => s.status === "online").length;
		const hostOnlyCount = servers.filter((s) => s.orchestrator === "none").length;
		const parts = [
			`${servers.length} ${servers.length === 1 ? "server" : "servers"}`,
			onlineCount === servers.length ? "all online" : `${onlineCount} online`,
		];
		if (hostOnlyCount > 0) {
			parts.push(`${hostOnlyCount} runs host apps only`);
		}
		return parts.join(" · ");
	}, [servers]);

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
				active="apps"
				counts={{
					servers: canViewServers ? servers.length : undefined,
					containers: canViewContainers ? containerSummary.data?.total : undefined,
					apps: canViewApps ? totalApps : undefined,
					images: canViewImages ? imagesQuery.data?.length : undefined,
					healthChecks: canViewHealth ? healthChecks.length : undefined,
					backups: canViewBackups ? backupPolicies.length : undefined,
				}}
			/>

			<div className="flex flex-wrap items-center gap-2.5">
				<div className="relative w-full sm:w-64">
					<Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
					<Input
						ref={searchRef}
						placeholder="Search name, unit or PM2 id"
						className="h-8 pl-8 pr-8 text-xs"
						value={filters.search}
						onChange={(event) => setSearch(event.target.value)}
					/>
					<kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-px font-mono text-[10px] text-muted-foreground">
						/
					</kbd>
				</div>

				<div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
					{(
						[
							{ key: "all", label: "All", count: allCount },
							{ key: "running", label: "Running", count: runningResult?.totalItems ?? 0 },
							{ key: "stopped", label: "Stopped", count: stoppedResult?.totalItems ?? 0 },
							{ key: "failed", label: "Failed", count: failedResult?.totalItems ?? 0 },
						] as const
					).map((seg) => (
						<button
							key={seg.key}
							type="button"
							onClick={() => setCustom("status", seg.key)}
							className={cn(
								"inline-flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-xs",
								filters.custom.status === seg.key
									? "bg-card font-medium text-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							<span>{seg.label}</span>
							<span className="font-mono text-[11px] text-muted-foreground">{seg.count}</span>
						</button>
					))}
				</div>

				<Select value={filters.custom.server} onValueChange={(value) => setCustom("server", value)}>
					<SelectTrigger className="h-8 w-44 text-xs">
						<SelectValue placeholder="All servers" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All servers</SelectItem>
						{servers
							.filter((s) => s.view_scope !== "docker")
							.map((server) => (
								<SelectItem key={server.id} value={server.id}>
									{server.name || server.hostname}
								</SelectItem>
							))}
					</SelectContent>
				</Select>

				<Select value={filters.custom.source} onValueChange={(value) => setCustom("source", value)}>
					<SelectTrigger className="h-8 w-36 text-xs">
						<SelectValue placeholder="All sources" />
					</SelectTrigger>
					<SelectContent>
						{sourceOptions.map((source) => (
							<SelectItem key={source} value={source}>
								{source === "all" ? "All sources" : source === "pm2" ? "PM2" : source}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			{dockerScopedServers.length > 0 ? (
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3.5 py-2.5 text-xs">
					<div className="flex items-center gap-2 text-muted-foreground">
						<Info className="h-4 w-4 shrink-0" />
						<span>
							{dockerScopedServers[0].name || dockerScopedServers[0].hostname}
							{dockerScopedServers.length > 1
								? ` (+${dockerScopedServers.length - 1} more)`
								: ""}{" "}
							is set to Docker only, so its apps aren&apos;t listed here.
						</span>
					</div>
					<Link
						to={`/servers/${dockerScopedServers[0].id}`}
						className="font-medium text-primary hover:underline"
					>
						Change view scope
					</Link>
				</div>
			) : null}

			{isLoading ? (
				<QueryState variant="loading" title="Loading applications" />
			) : isError ? (
				<QueryState
					variant="error"
					title="Couldn't load applications"
					description="Failed to fetch host applications from PocketBase."
					onRetry={() => void refetch()}
				/>
			) : apps.length === 0 ? (
				<QueryState
					variant="empty"
					icon={LayoutGrid}
					title={
						filters.search ||
						filters.custom.status !== "all" ||
						filters.custom.server !== "all" ||
						filters.custom.source !== "all"
							? "No applications match your filters"
							: "No applications reported"
					}
					description="systemd units, PM2 apps and listening services will appear once agents report them."
				/>
			) : (
				<div className="overflow-hidden rounded-[10px] border border-border bg-card">
					<div className="overflow-x-auto">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>App</TableHead>
									<TableHead className="w-40">Server</TableHead>
									<TableHead className="w-36">Status</TableHead>
									<TableHead className="hidden w-28 md:table-cell">Ports</TableHead>
									<TableHead className="hidden w-20 lg:table-cell">CPU</TableHead>
									<TableHead className="hidden w-24 lg:table-cell">Memory</TableHead>
									<TableHead className="hidden w-24 xl:table-cell">Restarts</TableHead>
									<TableHead className="hidden w-36 xl:table-cell">Health</TableHead>
									<TableHead className="w-24 text-right" />
								</TableRow>
							</TableHeader>
							<TableBody>
								{apps.map((app) => {
									const ports = formatAppPorts(app.ports, 1);
									const appCheck = matchAppHealthChecks(healthChecks, app)[0];
									const uptime = app.uptime_seconds > 0 ? formatUptime(app.uptime_seconds) : "";

									return (
										<TableRow
											key={app.id}
											className="cursor-pointer hover:bg-secondary/40"
											onClick={() => setSelectedApp(app)}
										>
											<TableCell>
												<div className="flex items-center gap-2.5">
													<div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-background">
														<SourceIcon source={app.source} />
													</div>
													<div className="min-w-0">
														<p className="truncate font-mono text-xs font-medium text-foreground">
															{app.name}
														</p>
														<p
															className="truncate font-mono text-[11px] text-muted-foreground"
															title={appSourceSubtitle(app)}
														>
															{appSourceSubtitle(app)}
														</p>
													</div>
												</div>
											</TableCell>
											<TableCell className="text-xs" onClick={(e) => e.stopPropagation()}>
												<Link
													to={`/servers/${app.server}`}
													className="font-medium text-foreground hover:underline"
												>
													{serverNames.get(app.server) ?? app.server}
												</Link>
											</TableCell>
											<TableCell>
												{app.status === "running" ? (
													<span className="inline-flex items-center gap-1.5 font-mono text-xs text-primary">
														<CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
														{uptime ? `running · ${uptime}` : "running"}
													</span>
												) : app.status === "failed" ? (
													<span className="inline-flex items-center gap-1.5 font-mono text-xs text-destructive">
														<CircleX className="h-3.5 w-3.5 shrink-0" />
														failed
													</span>
												) : (
													<span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
														<CirclePause className="h-3.5 w-3.5 shrink-0" />
														{app.status}
													</span>
												)}
											</TableCell>
											<TableCell className="hidden font-mono text-xs text-muted-foreground md:table-cell">
												{ports.primary}
												{ports.extra > 0 ? ` +${ports.extra}` : ""}
											</TableCell>
											<TableCell className="hidden font-mono text-xs tabular-nums text-muted-foreground lg:table-cell">
												{app.status === "running" ? `${app.cpu_percent.toFixed(1)}%` : "—"}
											</TableCell>
											<TableCell className="hidden font-mono text-xs tabular-nums text-muted-foreground lg:table-cell">
												{app.mem_bytes > 0 ? formatBytes(app.mem_bytes, 0) : "—"}
											</TableCell>
											<TableCell className="hidden font-mono text-xs tabular-nums xl:table-cell">
												{app.restarts > 0 ? (
													<span className="inline-flex items-center gap-1 text-amber-400">
														<RotateCw className="h-3 w-3" />
														{app.restarts}
													</span>
												) : (
													<span className="text-muted-foreground">0</span>
												)}
											</TableCell>
											<TableCell className="hidden font-mono text-xs xl:table-cell">
												{appCheck ? (
													<span
														className={cn(
															"inline-flex items-center gap-1.5",
															appCheck.status === "healthy"
																? "text-primary"
																: appCheck.status === "unhealthy"
																	? "text-destructive"
																	: "text-muted-foreground",
														)}
													>
														<span className="h-1.5 w-1.5 rounded-full bg-current" />
														{appCheck.status} · {appCheck.check_type}
													</span>
												) : (
													<span className="text-muted-foreground">—</span>
												)}
											</TableCell>
											<TableCell onClick={(e) => e.stopPropagation()}>
												<div className="flex items-center justify-end gap-1">
													{app.source === "process" ? (
														<Badge
															variant="outline"
															className="gap-1 font-mono text-[11px] text-muted-foreground"
														>
															<Lock className="h-3 w-3" />
															read-only
														</Badge>
													) : null}
													<HostActionsMenu
														serverID={app.server}
														app={app}
														serverOnline={onlineServers.get(app.server) ?? false}
														size="icon-xs"
													/>
												</div>
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					</div>
				</div>
			)}

			<div className="flex items-center justify-between">
				<PerPageSelector value={filters.perPage} onChange={setPerPage} />
				<PaginationControls
					page={filters.page}
					totalPages={appsResult?.totalPages ?? 0}
					totalItems={totalApps}
					onPageChange={setPage}
					label="applications"
				/>
			</div>

			<AppSheet
				open={selectedApp !== null}
				onOpenChange={(nextOpen) => {
					if (!nextOpen) setSelectedApp(null);
				}}
				apps={apps}
				selectedApp={selectedApp}
				onSelectApp={setSelectedApp}
				serverNameMap={serverNames}
				serverOnlineMap={onlineServers}
				processes={processesQuery.data}
				healthChecks={healthChecks}
				backupPolicies={backupPolicies}
				backupRecords={backupRecords}
			/>
		</div>
	);
}
