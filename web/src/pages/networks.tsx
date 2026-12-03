import { useMemo, useState } from "react";
import { Network, Plus, Trash2, Link2, Unlink2, Search, MoreHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCollection } from "@/hooks/use-collection";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServerContainers } from "@/hooks/use-server-resources";
import { useServers } from "@/hooks/use-servers";
import { useListFilters } from "@/hooks/use-list-filters";
import { useRealtime } from "@/hooks/use-realtime";
import { CreateNetworkDialog } from "@/components/networks/create-network-dialog";
import { ConnectDialog } from "@/components/networks/connect-dialog";
import { DisconnectDialog } from "@/components/networks/disconnect-dialog";
import { RemoveNetworkDialog } from "@/components/networks/remove-network-dialog";
import { containersOnNetwork, isOnNetwork } from "@/lib/docker-networks";
import { failedEmpty } from "@/lib/query-state";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { PerPageSelector } from "@/components/ui/per-page-selector";
import { isProtectedDockerNetwork } from "@/lib/docker-networks";
import type { NetworkRecord, ContainerRecord, ServerContainer } from "@/types/pocketbase";

export default function NetworksPage({ serverId }: { serverId?: string }) {
	const { filters, setSearch, setPage, setPerPage, setCustom, pbOptions } = useListFilters({
		defaultSort: "name",
		searchFields: ["name", "network_id", "driver"],
		customFilters: { server: "server" },
		lockedFilters: serverId ? { server: serverId } : undefined,
	});
	const [createOpen, setCreateOpen] = useState(false);
	const [removeTarget, setRemoveTarget] = useState<NetworkRecord | null>(null);
	const [connectTarget, setConnectTarget] = useState<{
		network: NetworkRecord;
		mode: "connect" | "disconnect";
	} | null>(null);

	const serverFilter = filters.custom.server ?? "all";

	const canViewContainers = useHasCapability("containers.view");
	const { data: serversData } = useServers();
	const { data: networksResult, isLoading } = useCollection("networks", pbOptions);
	const scoped = serverFilter !== "all";
	const scopedContainers = useServerContainers(
		scoped ? serverFilter : undefined,
		scoped && canViewContainers,
	);
	const fleetContainers = useCollection("containers", { perPage: 500, enabled: !scoped });

	useRealtime("networks");

	const servers = serversData ?? [];
	const networks = useMemo(
		() => (networksResult?.items ?? []) as NetworkRecord[],
		[networksResult?.items],
	);
	const loadedContainers: ServerContainer[] | undefined = scoped
		? scopedContainers.data
		: (fleetContainers.data?.items as ContainerRecord[] | undefined);
	const containers = loadedContainers ?? [];
	const containersFailed = failedEmpty(scoped ? scopedContainers : fleetContainers);
	const containersReason = !canViewContainers
		? "Missing containers.view"
		: loadedContainers
			? ""
			: containersFailed
				? "Couldn't load containers"
				: "Loading containers";
	const totalNetworks = networksResult?.totalItems ?? 0;

	const serverName = (serverId: string) => {
		const s = servers.find((sv) => sv.id === serverId);
		return s?.name || s?.hostname || "—";
	};

	const serverContainers = (serverId: string) => containers.filter((c) => c.server === serverId);
	const canRemoveNetwork = (network: NetworkRecord) => !isProtectedDockerNetwork(network);

	return (
		<div className="flex flex-col gap-6">
			{/* Header */}
			<div className="flex items-center justify-between">
				<div className="flex items-center gap-2">
					<Network className="h-5 w-5 text-muted-foreground" />
					<h1 className="text-2xl font-semibold">Networks</h1>
					{!isLoading && (
						<Badge variant="secondary" className="ml-1">
							{totalNetworks}
						</Badge>
					)}
				</div>
				<Button size="sm" onClick={() => setCreateOpen(true)} disabled={serverFilter === "all"}>
					<Plus className="mr-1.5 h-3.5 w-3.5" />
					Create Network
				</Button>
			</div>

			{/* Filters */}
			<div className="flex items-center gap-3">
				{!serverId && (
					<Select
						value={serverFilter}
						onValueChange={(value) => {
							setCustom("server", value !== "all" ? value : "");
						}}
					>
						<SelectTrigger className="w-48">
							<SelectValue placeholder="All Servers" />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All Servers</SelectItem>
							{servers.map((s) => (
								<SelectItem key={s.id} value={s.id}>
									{s.hostname}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				)}
				<div className="relative w-64">
					<Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						placeholder="Search networks..."
						value={filters.search}
						onChange={(e) => setSearch(e.target.value)}
						className="pl-8"
					/>
				</div>
			</div>

			{/* Table */}
			{isLoading ? (
				<div className="space-y-2">
					{[1, 2, 3, 4].map((i) => (
						<Skeleton key={i} className="h-10 w-full" />
					))}
				</div>
			) : networks.length === 0 ? (
				<p className="text-sm text-muted-foreground">No networks found.</p>
			) : (
				<div className="rounded-md border">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Name</TableHead>
								<TableHead>Driver</TableHead>
								<TableHead>Scope</TableHead>
								<TableHead>Subnet</TableHead>
								<TableHead>Gateway</TableHead>
								<TableHead>Internal</TableHead>
								{serverFilter === "all" && <TableHead>Server</TableHead>}
								<TableHead className="w-12" />
							</TableRow>
						</TableHeader>
						<TableBody>
							{networks.map((net) => (
								<TableRow key={net.id}>
									<TableCell className="font-medium">{net.name}</TableCell>
									<TableCell>
										<Badge variant="secondary">{net.driver || "—"}</Badge>
									</TableCell>
									<TableCell className="text-xs text-muted-foreground">
										{net.scope || "—"}
									</TableCell>
									<TableCell className="font-mono text-xs">{net.subnet || "—"}</TableCell>
									<TableCell className="font-mono text-xs">{net.gateway || "—"}</TableCell>
									<TableCell>
										{net.internal ? (
											<Badge variant="outline">Yes</Badge>
										) : (
											<span className="text-xs text-muted-foreground">No</span>
										)}
									</TableCell>
									{serverFilter === "all" && (
										<TableCell className="text-xs text-muted-foreground">
											{serverName(net.server)}
										</TableCell>
									)}
									<TableCell>
										<DropdownMenu>
											<DropdownMenuTrigger asChild>
												<Button variant="ghost" size="icon" className="h-8 w-8">
													<MoreHorizontal className="h-4 w-4" />
												</Button>
											</DropdownMenuTrigger>
											<DropdownMenuContent align="end">
												<DropdownMenuItem
													className="data-[disabled]:pointer-events-auto"
													disabled={!!containersReason}
													title={containersReason || undefined}
													onClick={() =>
														setConnectTarget({
															network: net,
															mode: "connect",
														})
													}
												>
													<Link2 className="mr-2 h-3.5 w-3.5" />
													Connect Container
												</DropdownMenuItem>
												<DropdownMenuItem
													className="data-[disabled]:pointer-events-auto"
													disabled={!!containersReason}
													title={containersReason || undefined}
													onClick={() =>
														setConnectTarget({
															network: net,
															mode: "disconnect",
														})
													}
												>
													<Unlink2 className="mr-2 h-3.5 w-3.5" />
													Disconnect Container
												</DropdownMenuItem>
												<DropdownMenuItem
													className="text-destructive"
													disabled={!canRemoveNetwork(net)}
													onClick={() => {
														if (canRemoveNetwork(net)) {
															setRemoveTarget(net);
														}
													}}
												>
													<Trash2 className="mr-2 h-3.5 w-3.5" />
													{canRemoveNetwork(net) ? "Remove" : "Protected"}
												</DropdownMenuItem>
											</DropdownMenuContent>
										</DropdownMenu>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			)}

			<div className="flex items-center justify-between">
				<PerPageSelector value={filters.perPage} onChange={setPerPage} />
				<PaginationControls
					page={filters.page}
					totalPages={networksResult?.totalPages ?? 0}
					totalItems={totalNetworks}
					onPageChange={setPage}
					label="networks"
				/>
			</div>

			{/* Create Dialog */}
			{serverFilter !== "all" && (
				<CreateNetworkDialog
					open={createOpen}
					onOpenChange={setCreateOpen}
					serverID={serverFilter}
				/>
			)}

			{connectTarget?.mode === "connect" ? (
				<ConnectDialog
					network={connectTarget.network}
					serverName={serverName(connectTarget.network.server)}
					containers={serverContainers(connectTarget.network.server).filter(
						(c) => !isOnNetwork(c, connectTarget.network.name),
					)}
					onClose={() => setConnectTarget(null)}
				/>
			) : null}
			{connectTarget?.mode === "disconnect" ? (
				<DisconnectDialog
					network={connectTarget.network}
					serverName={serverName(connectTarget.network.server)}
					containers={containersOnNetwork(
						serverContainers(connectTarget.network.server),
						connectTarget.network.name,
					)}
					onClose={() => setConnectTarget(null)}
				/>
			) : null}
			{removeTarget ? (
				<RemoveNetworkDialog
					network={removeTarget}
					serverName={serverName(removeTarget.server)}
					connected={
						containersReason
							? null
							: containersOnNetwork(serverContainers(removeTarget.server), removeTarget.name).length
					}
					unknownReason={
						containersReason === "Missing containers.view"
							? "Unknown without containers.view"
							: containersReason
					}
					onClose={() => setRemoveTarget(null)}
				/>
			) : null}
		</div>
	);
}
