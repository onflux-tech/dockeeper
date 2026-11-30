import { useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import {
	ArrowDownUp,
	ArrowUpRight,
	ChevronDown,
	CircleAlert,
	CloudOff,
	Ellipsis,
	ExternalLink,
	History,
	Info,
	LoaderCircle,
	Pencil,
	Plus,
	Search,
	SearchX,
	Server,
	Tag,
	Trash2,
	X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { PerPageSelector } from "@/components/ui/per-page-selector";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { CascadeDeleteDialog } from "@/components/cascade-delete-dialog";
import { EditServerDialog } from "@/components/server/edit-server-dialog";
import { FleetTabs } from "@/components/servers/fleet-tabs";
import { AddServerSheet } from "@/pages/server-create";
import { useBackupPolicies } from "@/hooks/use-backups";
import { useContainerSummary } from "@/hooks/use-containers";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useHostAppSummary } from "@/hooks/use-host-inventory";
import { useImagesList } from "@/hooks/use-images";
import { useListFilters } from "@/hooks/use-list-filters";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServers, useDeleteServer } from "@/hooks/use-servers";
import { useSystemVersion } from "@/hooks/use-settings";
import { useTagNames } from "@/hooks/use-tags";
import {
	agentVersionNote,
	filterAndSortServers,
	fleetSubtitle,
	serverTags,
	type FleetSortKey,
} from "@/lib/fleet";
import type { ServerRecord } from "@/types/pocketbase";

const SORT_LABELS: Record<FleetSortKey, string> = {
	name: "Name",
	status: "Status",
	cpu: "CPU",
	ram: "RAM",
	disk: "Disk",
	uptime: "Uptime",
};

const SORT_DIRECTIONS: Record<FleetSortKey, "asc" | "desc"> = {
	name: "asc",
	status: "asc",
	cpu: "desc",
	ram: "desc",
	disk: "desc",
	uptime: "desc",
};

const STATUS_TONES: Record<string, string> = {
	online: "text-success",
	pending: "text-warning",
	offline: "text-destructive",
	error: "text-destructive",
};

function sortKeyOf(value: string): FleetSortKey {
	return value in SORT_LABELS ? (value as FleetSortKey) : "name";
}

function percentTone(value: number): string {
	if (value >= 80) return "bg-destructive";
	if (value >= 50) return "bg-warning";
	return "bg-success";
}

function uptimeLabel(seconds: number): string {
	if (!seconds || seconds <= 0) return "—";
	const days = Math.floor(seconds / 86_400);
	if (days > 0) return `${days}d`;
	const hours = Math.floor(seconds / 3_600);
	return hours > 0 ? `${hours}h` : "—";
}

function clockLabel(value?: string | number): string {
	if (!value) return "—";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "—";
	return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function runsLabel(orchestrator: string): string {
	switch (orchestrator) {
		case "podman":
			return "Podman";
		case "kubernetes":
			return "Kubernetes";
		case "none":
			return "Host only";
		default:
			return "Docker";
	}
}

function Meter({ value }: { value: number }) {
	if (value == null || Number.isNaN(value))
		return <span className="text-xs text-muted-foreground">—</span>;
	const percent = Math.min(100, Math.max(0, value));
	return (
		<div className="flex items-center gap-2">
			<div className="hidden h-1 w-12 overflow-hidden rounded-full bg-secondary sm:block">
				<div
					className={`h-1 rounded-full ${percentTone(percent)}`}
					style={{ width: `${percent}%` }}
				/>
			</div>
			<span className="font-mono text-xs">{percent.toFixed(1)}%</span>
		</div>
	);
}

function TagsCell({ server }: { server: ServerRecord }) {
	const tags = serverTags(server);
	if (tags.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
	const visible = tags.slice(0, 2);
	const extra = tags.length - visible.length;
	return (
		<div className="flex items-center gap-1">
			{visible.map((tag) => (
				<span
					key={tag}
					className="flex h-[22px] items-center rounded-md border border-border bg-secondary px-1.5 text-[11px] font-medium text-muted-foreground"
				>
					{tag}
				</span>
			))}
			{extra > 0 && <span className="text-[11px] font-medium text-subtle">+{extra}</span>}
		</div>
	);
}

function TableHeadRow() {
	return (
		<TableHeader>
			<TableRow className="h-[38px] border-border bg-background/60 hover:bg-background/60">
				<TableHead className="text-[12px] font-medium text-subtle">Server</TableHead>
				<TableHead className="hidden w-[150px] text-[12px] font-medium text-subtle xl:table-cell">
					Tags
				</TableHead>
				<TableHead className="hidden w-[170px] text-[12px] font-medium text-subtle lg:table-cell">
					Runs
				</TableHead>
				<TableHead className="w-[72px] text-[12px] font-medium text-subtle sm:w-[112px]">
					CPU
				</TableHead>
				<TableHead className="hidden w-[112px] text-[12px] font-medium text-subtle sm:table-cell">
					RAM
				</TableHead>
				<TableHead className="hidden w-[112px] text-[12px] font-medium text-subtle xl:table-cell">
					Disk
				</TableHead>
				<TableHead className="hidden w-[116px] text-[12px] font-medium text-subtle xl:table-cell">
					Agent
				</TableHead>
				<TableHead className="hidden w-[56px] text-[12px] font-medium text-subtle lg:table-cell">
					Up
				</TableHead>
				<TableHead className="w-[36px]" />
			</TableRow>
		</TableHeader>
	);
}

function LoadingTable() {
	return (
		<div className="overflow-hidden rounded-xl border border-border bg-card">
			<Table>
				<TableHeadRow />
				<TableBody>
					{Array.from({ length: 5 }).map((_, row) => (
						<TableRow key={row} className="h-[60px] border-border hover:bg-transparent">
							<TableCell>
								<div className="flex items-center gap-3">
									<Skeleton className="size-2 rounded-full" />
									<div className="flex flex-col gap-1.5">
										<Skeleton className="h-3 w-32" />
										<Skeleton className="h-2.5 w-24" />
									</div>
								</div>
							</TableCell>
							<TableCell className="hidden xl:table-cell">
								<Skeleton className="h-4 w-16" />
							</TableCell>
							<TableCell className="hidden lg:table-cell">
								<Skeleton className="h-4 w-20" />
							</TableCell>
							<TableCell>
								<Skeleton className="h-3 w-14" />
							</TableCell>
							<TableCell className="hidden sm:table-cell">
								<Skeleton className="h-3 w-14" />
							</TableCell>
							<TableCell className="hidden xl:table-cell">
								<Skeleton className="h-3 w-14" />
							</TableCell>
							<TableCell className="hidden xl:table-cell">
								<Skeleton className="h-3 w-16" />
							</TableCell>
							<TableCell className="hidden lg:table-cell">
								<Skeleton className="h-3 w-8" />
							</TableCell>
							<TableCell>
								<Skeleton className="h-6 w-6" />
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			<div className="flex h-[31.5px] items-center gap-1.5 border-t border-border px-3 text-[11px] text-subtle">
				<LoaderCircle className="size-3 animate-spin" aria-hidden />
				Loading servers
			</div>
		</div>
	);
}

export default function ServersPage() {
	const { filters, setSearch, setPage, setPerPage, setSort } = useListFilters({
		defaultSort: "name",
		searchFields: ["name", "hostname", "ip_address"],
	});
	const [searchParams, setSearchParams] = useSearchParams();
	const tagValue = searchParams.get("tag") ?? "all";

	const canManage = useHasCapability("servers.manage");
	const canViewContainers = useHasCapability("containers.view");
	const canViewApps = useHasCapability("host.apps.view");
	const canViewImages = useHasCapability("images.view");
	const canViewHealth = useHasCapability("health.view");
	const canViewBackups = useHasCapability("backups.view");
	const canViewTags = useHasCapability("tags.view");

	const serversQuery = useServers(true, 15_000);
	const containerSummary = useContainerSummary(canViewContainers);
	const hostAppSummary = useHostAppSummary(canViewApps);
	const images = useImagesList(canViewImages);
	const healthChecks = useHealthChecks(undefined, 30_000, canViewHealth);
	const backupPolicies = useBackupPolicies(undefined, canViewBackups);
	const tagNames = useTagNames("server", canViewTags);
	const version = useSystemVersion();
	const deleteServer = useDeleteServer();
	const navigate = useNavigate();
	const location = useLocation();
	const addOpen = location.pathname === "/servers/create";
	const initialAddMode =
		new URLSearchParams(location.search).get("mode") === "quick" ? "quick" : "named";

	const [deleteTarget, setDeleteTarget] = useState<ServerRecord | null>(null);
	const [editTarget, setEditTarget] = useState<ServerRecord | null>(null);

	const servers = serversQuery.data ?? [];
	const sortKey = sortKeyOf(filters.sort);
	const filtered = filterAndSortServers(servers, {
		search: filters.search,
		tag: tagValue,
		sort: sortKey,
	});
	const totalFiltered = filtered.length;
	const start = (filters.page - 1) * filters.perPage;
	const visible = filtered.slice(start, start + filters.perPage);
	const hasFilters = filters.search.trim() !== "" || tagValue !== "all";
	const partial = serversQuery.isError && servers.length > 0;
	const offlineServer = filtered.find((server) => server.status === "offline");
	const note = agentVersionNote(servers, version.data?.version);
	const tags = tagNames.data?.items ?? [];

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

	function clearFilters() {
		setSearch("");
		setTagFilter("all");
		setPage(1);
	}

	const tabCounts = {
		servers: serversQuery.data ? servers.length : undefined,
		containers: containerSummary.data?.total,
		apps: hostAppSummary.data?.total,
		images: images.data?.length,
		healthChecks: healthChecks.data?.length,
		backups: backupPolicies.data?.length,
	};

	return (
		<div className="flex flex-col gap-6">
			<div className="flex items-end justify-between gap-4">
				<div className="flex flex-col gap-1">
					<h1 className="text-[28px] font-semibold tracking-[-0.6px]">Servers</h1>
					<p className="text-[15px] text-muted-foreground">
						{serversQuery.data
							? fleetSubtitle(servers)
							: serversQuery.isError
								? "The fleet list is unavailable"
								: "Loading your fleet"}
					</p>
				</div>
				{canManage && (
					<Button
						variant="secondary"
						className="h-9 gap-2 px-3.5"
						onClick={() => navigate("/servers/create")}
					>
						<Plus className="size-4" />
						Add server
					</Button>
				)}
			</div>

			<FleetTabs active="servers" counts={tabCounts} />

			<div className="flex flex-wrap items-center gap-2.5 lg:gap-2">
				<div className="relative w-full sm:w-[300px] lg:w-[220px] xl:w-[300px]">
					<Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" />
					<Input
						value={filters.search}
						onChange={(event) => setSearch(event.target.value)}
						placeholder="Search name, hostname or IP"
						className="h-[34px] pl-8 text-[13px]"
					/>
				</div>

				<div className="flex flex-wrap items-center gap-2 lg:gap-1.5">
					<button
						type="button"
						onClick={() => setTagFilter("all")}
						className={`flex h-[30px] items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium ${
							tagValue === "all"
								? "border-primary bg-primary/12 text-foreground"
								: "border-border text-muted-foreground"
						}`}
					>
						All
						{serversQuery.data && (
							<span className="font-mono text-[11px] text-subtle">{servers.length}</span>
						)}
					</button>
					{tags.map((tag) => (
						<button
							key={tag.name}
							type="button"
							onClick={() => setTagFilter(tag.name)}
							className={`flex h-[30px] items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium ${
								tagValue === tag.name
									? "border-primary bg-primary/12 text-foreground"
									: "border-border text-muted-foreground"
							}`}
						>
							<Tag className="size-3" />
							{tag.name}
							<span className="font-mono text-[11px] text-subtle">{tag.count}</span>
						</button>
					))}
				</div>

				<div className="ml-auto">
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="outline" className="h-[34px] gap-2 px-2.5 text-[13px] font-medium">
								<ArrowDownUp className="size-[13px]" />
								{SORT_LABELS[sortKey]}
								<ChevronDown className="size-[13px]" />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							{(Object.keys(SORT_LABELS) as FleetSortKey[]).map((key) => (
								<DropdownMenuItem key={key} onClick={() => setSort(key)}>
									{SORT_LABELS[key]}
									<span className="ml-auto text-[11px] text-subtle">
										{sortKey === key ? (SORT_DIRECTIONS[key] === "asc" ? "↑" : "↓") : ""}
									</span>
								</DropdownMenuItem>
							))}
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</div>

			{serversQuery.isLoading ? (
				<LoadingTable />
			) : serversQuery.isError && servers.length === 0 ? (
				<div className="flex min-h-[236px] items-center justify-center rounded-xl border border-border bg-card">
					<QueryState
						variant="error"
						icon={CircleAlert}
						title="Couldn't load servers"
						description="The manager didn't answer. Every fleet tab needs this list first."
						onRetry={() => void serversQuery.refetch()}
						footer={`Tried ${serversQuery.failureCount} times · live updates resume on their own`}
					/>
				</div>
			) : servers.length === 0 ? (
				<div className="flex min-h-[236px] items-center justify-center rounded-xl border border-border bg-card">
					<QueryState
						variant="empty"
						icon={Server}
						title="No servers yet"
						description="Install the agent on a host. It connects out to this manager on port 50051."
						action={
							canManage ? (
								<Button
									className="h-8 gap-2 px-3.5 text-[13px]"
									onClick={() => navigate("/servers/create")}
								>
									<Plus className="size-3.5" />
									Add server
								</Button>
							) : undefined
						}
						footer={canManage ? "Add server shows the install command." : undefined}
					/>
				</div>
			) : filtered.length === 0 && hasFilters ? (
				<div className="flex min-h-[236px] items-center justify-center rounded-xl border border-border bg-card">
					<QueryState
						variant="empty"
						icon={SearchX}
						title="No servers match your filters"
						description={
							<div className="flex flex-wrap items-center justify-center gap-1.5">
								{filters.search.trim() !== "" && (
									<span className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
										{filters.search}
										<button type="button" onClick={() => setSearch("")} aria-label="Clear search">
											<X className="size-[11px]" />
										</button>
									</span>
								)}
								{tagValue !== "all" && (
									<span className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
										{tagValue}
										<button
											type="button"
											onClick={() => setTagFilter("all")}
											aria-label="Clear tag filter"
										>
											<X className="size-[11px]" />
										</button>
									</span>
								)}
							</div>
						}
						action={
							<Button
								variant="secondary"
								className="h-8 gap-2 px-3.5 text-[13px]"
								onClick={clearFilters}
							>
								<X className="size-3.5" />
								Clear filters
							</Button>
						}
					/>
				</div>
			) : (
				<>
					<div className="overflow-hidden rounded-xl border border-border bg-card">
						{partial && (
							<div className="flex h-[31.5px] items-center gap-2 border-b border-warning/20 bg-warning/[0.08] px-3 text-[12px] text-muted-foreground">
								<CloudOff className="size-[13px] text-warning" />
								<span>
									Couldn't refresh · showing the list from {clockLabel(serversQuery.dataUpdatedAt)}
								</span>
								<span className="flex-1" />
								<button
									type="button"
									className="text-[12px] font-medium text-primary"
									onClick={() => void serversQuery.refetch()}
								>
									Retry
								</button>
							</div>
						)}
						{offlineServer && (
							<div className="flex h-[31.5px] items-center gap-2 border-b border-warning/20 bg-warning/[0.08] px-3 text-[12px] text-muted-foreground">
								<History className="size-[13px] text-warning" />
								<span>
									{offlineServer.name} offline since {clockLabel(offlineServer.last_seen)}
								</span>
								<span className="flex-1" />
								<button
									type="button"
									className="flex items-center gap-1 text-[12px] font-medium text-foreground"
									onClick={() => navigate(`/servers/${offlineServer.id}`)}
								>
									Troubleshoot
									<ArrowUpRight className="size-3" />
								</button>
							</div>
						)}
						<Table>
							<TableHeadRow />
							<TableBody>
								{visible.map((server) => {
									const containers = canViewContainers
										? (containerSummary.data?.by_server?.[server.id] ?? 0)
										: undefined;
									const apps = canViewApps
										? (hostAppSummary.data?.by_server?.[server.id] ?? 0)
										: undefined;
									const runsCount = server.orchestrator === "none" ? apps : containers;
									const runsNoun = server.orchestrator === "none" ? "apps" : "containers";
									return (
										<TableRow
											key={server.id}
											className={`h-[60px] cursor-pointer border-border ${
												server.status === "offline" ? "bg-destructive/[0.04]" : ""
											}`}
											onClick={() => navigate(`/servers/${server.id}`)}
										>
											<TableCell>
												<div className="flex items-center gap-3">
													<span
														className={`size-2 shrink-0 rounded-full ${
															server.status === "offline" || server.status === "error"
																? "bg-destructive"
																: server.status === "pending"
																	? "bg-warning"
																	: "bg-success"
														}`}
													/>
													<div className="flex min-w-0 flex-col gap-0.5">
														<div className="flex items-center gap-2">
															<span className="truncate text-[14px] font-semibold">
																{server.name}
															</span>
															<span
																className={`text-[11px] font-medium ${
																	STATUS_TONES[server.status] ?? "text-muted-foreground"
																}`}
															>
																{server.status}
															</span>
														</div>
														<span className="truncate font-mono text-[12px] text-subtle">
															{[server.hostname, server.ip_address].filter(Boolean).join(" · ") ||
																"—"}
														</span>
													</div>
												</div>
											</TableCell>
											<TableCell className="hidden xl:table-cell">
												<TagsCell server={server} />
											</TableCell>
											<TableCell className="hidden lg:table-cell">
												<div className="flex flex-col gap-0.5">
													<span className="text-[13px] font-medium">
														{runsLabel(server.orchestrator)}
													</span>
													<span className="text-[12px] text-subtle">
														{runsCount !== undefined ? `${runsCount} ${runsNoun}` : `— ${runsNoun}`}
													</span>
												</div>
											</TableCell>
											<TableCell className="w-[72px] sm:w-[112px]">
												{server.status === "online" ? (
													<Meter value={server.current_cpu ?? 0} />
												) : (
													<span className="text-xs text-muted-foreground">—</span>
												)}
											</TableCell>
											<TableCell className="hidden sm:table-cell">
												{server.status === "online" ? (
													<Meter value={server.current_ram ?? 0} />
												) : (
													<span className="text-xs text-muted-foreground">—</span>
												)}
											</TableCell>
											<TableCell className="hidden xl:table-cell">
												{server.status === "online" ? (
													<Meter value={server.current_disk ?? 0} />
												) : (
													<span className="text-xs text-muted-foreground">—</span>
												)}
											</TableCell>
											<TableCell className="hidden xl:table-cell">
												{server.agent_version ? (
													<div className="flex flex-col gap-0.5">
														<span
															className={`flex items-center gap-1.5 font-mono text-[12px] font-medium ${
																server.agent_version === "dev" ? "text-warning" : ""
															}`}
														>
															{server.agent_version}
															{server.agent_version === "dev" && (
																<span className="rounded border border-warning/40 px-1 text-[10px] font-semibold text-warning">
																	build
																</span>
															)}
														</span>
														<span className="font-mono text-[11px] text-subtle">
															{server.os && server.arch ? `${server.os}/${server.arch}` : "—"}
														</span>
													</div>
												) : (
													<span className="text-xs text-muted-foreground">—</span>
												)}
											</TableCell>
											<TableCell className="hidden lg:table-cell">
												<span className="font-mono text-[12px] text-muted-foreground">
													{uptimeLabel(server.uptime_seconds)}
												</span>
											</TableCell>
											<TableCell>
												<DropdownMenu>
													<DropdownMenuTrigger asChild>
														<Button
															variant="ghost"
															size="icon-sm"
															aria-label={`Actions for ${server.name}`}
															onClick={(event) => event.stopPropagation()}
														>
															<Ellipsis className="size-4" />
														</Button>
													</DropdownMenuTrigger>
													<DropdownMenuContent
														align="end"
														onClick={(event) => event.stopPropagation()}
													>
														<DropdownMenuItem onClick={() => navigate(`/servers/${server.id}`)}>
															<ExternalLink />
															View details
														</DropdownMenuItem>
														{canManage && (
															<>
																<DropdownMenuItem onClick={() => setEditTarget(server)}>
																	<Pencil />
																	Edit
																</DropdownMenuItem>
																<DropdownMenuItem
																	variant="destructive"
																	onClick={() => setDeleteTarget(server)}
																>
																	<Trash2 />
																	Delete server
																</DropdownMenuItem>
															</>
														)}
													</DropdownMenuContent>
												</DropdownMenu>
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					</div>

					{note && (
						<div className="flex items-start gap-2 text-[12px] text-subtle">
							<Info className="mt-0.5 size-[13px] shrink-0" />
							<span>{note}</span>
						</div>
					)}

					{totalFiltered > filters.perPage && (
						<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
							<PerPageSelector value={filters.perPage} onChange={setPerPage} />
							<PaginationControls
								page={filters.page}
								totalPages={Math.ceil(totalFiltered / filters.perPage)}
								totalItems={totalFiltered}
								onPageChange={setPage}
								label="servers"
							/>
						</div>
					)}
				</>
			)}

			{deleteTarget && (
				<CascadeDeleteDialog
					open
					onOpenChange={(open) => {
						if (!open) setDeleteTarget(null);
					}}
					entityType="server"
					entityId={deleteTarget.id}
					entityName={deleteTarget.name ?? deleteTarget.hostname}
					onConfirm={() => {
						deleteServer.mutate(deleteTarget.id);
						setDeleteTarget(null);
					}}
				/>
			)}

			{editTarget && (
				<EditServerDialog
					key={editTarget.id}
					open
					onOpenChange={(open) => {
						if (!open) setEditTarget(null);
					}}
					server={editTarget}
				/>
			)}

			{addOpen && canManage && (
				<AddServerSheet
					open
					initialMode={initialAddMode}
					onOpenChange={(open) => {
						if (!open) navigate("/servers", { replace: true });
					}}
				/>
			)}
		</div>
	);
}
