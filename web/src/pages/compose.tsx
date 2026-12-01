import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
	AlertCircle,
	CheckCircle2,
	Download,
	Layers,
	MoreHorizontal,
	PanelRightOpen,
	Play,
	Plus,
	Search,
	SkipForward,
	Square,
	Trash2,
	X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
	StackDeleteConfirmDialog,
	StackDownConfirmDialog,
	StackSheet,
} from "@/components/compose/stack-sheet";
import {
	useComposeStacks,
	useDeleteStack,
	useImportStacks,
	type ComposeStackSummary,
	type StackImportResult,
} from "@/hooks/use-compose";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { useServers } from "@/hooks/use-servers";
import { relativeTime } from "@/lib/format";

const statusVariant: Record<string, "default" | "secondary" | "destructive"> = {
	running: "default",
	stopped: "secondary",
	partial: "destructive",
};

const importStatusBadge: Record<
	StackImportResult["status"],
	"default" | "secondary" | "destructive"
> = {
	imported: "default",
	skipped: "secondary",
	failed: "destructive",
};

export default function ComposePage({ serverId }: { serverId?: string }) {
	const [searchParams, setSearchParams] = useSearchParams();
	const [serverFilter, setServerFilter] = useState(serverId ?? "all");
	const [search, setSearch] = useState("");
	const [statusFilter, setStatusFilter] = useState("all");
	const [page, setPage] = useState(1);
	const [perPage, setPerPage] = useState(25);
	const [selectedStack, setSelectedStack] = useState<ComposeStackSummary | null>(null);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [initialOp, setInitialOp] = useState<{
		stackId: string;
		op: "up" | "pull" | "down";
		nonce: number;
	} | null>(null);
	const [downTarget, setDownTarget] = useState<ComposeStackSummary | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<ComposeStackSummary | null>(null);
	const [importResults, setImportResults] = useState<StackImportResult[] | null>(null);

	const canManage = useHasCapability("compose.manage");
	const effectiveServerId = serverId ?? (serverFilter !== "all" ? serverFilter : undefined);

	const serversQuery = useServers();
	const stacksQuery = useComposeStacks(effectiveServerId);
	const importStacks = useImportStacks();
	const deleteMut = useDeleteStack();

	useRealtime("compose_stacks");

	const servers = useMemo(() => serversQuery.data ?? [], [serversQuery.data]);
	const stacks = useMemo(() => stacksQuery.data ?? [], [stacksQuery.data]);

	const serverNameMap = useMemo(() => {
		const map = new Map<string, string>();
		for (const s of servers) {
			map.set(s.id, s.hostname);
		}
		return map;
	}, [servers]);

	const serverOnlineMap = useMemo(() => {
		const map = new Map<string, boolean>();
		for (const s of servers) {
			map.set(s.id, s.status === "online");
		}
		return map;
	}, [servers]);

	const deepLinkStackId = searchParams.get("stack");
	const deepLinkedStack = useMemo(
		() => (deepLinkStackId ? (stacks.find((s) => s.id === deepLinkStackId) ?? null) : null),
		[deepLinkStackId, stacks],
	);
	const activeSelectedStack = selectedStack ?? deepLinkedStack;
	const isSheetOpen = sheetOpen || !!deepLinkedStack;

	const filteredStacks = useMemo(() => {
		const q = search.trim().toLowerCase();
		return stacks.filter((s) => {
			if (statusFilter !== "all" && s.status !== statusFilter) return false;
			if (q && !s.name.toLowerCase().includes(q)) return false;
			return true;
		});
	}, [stacks, statusFilter, search]);

	const totalItems = filteredStacks.length;
	const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
	const safePage = Math.min(page, totalPages);
	const pagedStacks = useMemo(() => {
		const start = (safePage - 1) * perPage;
		return filteredStacks.slice(start, start + perPage);
	}, [filteredStacks, safePage, perPage]);

	const openSheetFor = (stack: ComposeStackSummary, op?: "up" | "pull") => {
		setSelectedStack(stack);
		setSheetOpen(true);
		if (op) {
			setInitialOp((prev) => ({ stackId: stack.id, op, nonce: (prev?.nonce ?? 0) + 1 }));
		}
	};

	const handleSheetOpenChange = (nextOpen: boolean) => {
		setSheetOpen(nextOpen);
		if (!nextOpen) {
			setSelectedStack(null);
			setInitialOp(null);
			if (searchParams.has("stack")) {
				setSearchParams(
					(prev) => {
						const next = new URLSearchParams(prev);
						next.delete("stack");
						return next;
					},
					{ replace: true },
				);
			}
		}
	};

	const handleImport = async () => {
		if (!effectiveServerId) return;
		try {
			const result = await importStacks.mutateAsync(effectiveServerId);
			setImportResults(result.results ?? []);
		} catch {
			void 0;
		}
	};

	return (
		<div className="flex flex-col gap-6">
			<PageHeader
				title="Compose Stacks"
				subtitle={
					!stacksQuery.isLoading ? (
						<Badge variant="secondary">{totalItems}</Badge>
					) : undefined
				}
				actions={
					canManage ? (
						<div className="flex flex-wrap items-center gap-2">
							<Button
								variant="outline"
								size="sm"
								onClick={() => void handleImport()}
								disabled={!effectiveServerId || importStacks.isPending}
								title={!effectiveServerId ? "Select a server to import stacks" : undefined}
							>
								<Download className="mr-1.5 h-3.5 w-3.5" />
								{importStacks.isPending ? "Importing..." : "Import Stacks"}
							</Button>
							<Button size="sm" asChild>
								<Link
									to={
										effectiveServerId
											? `/compose/create?server=${encodeURIComponent(effectiveServerId)}`
											: "/compose/create"
									}
								>
									<Plus className="mr-1.5 h-3.5 w-3.5" />
									Create Stack
								</Link>
							</Button>
						</div>
					) : undefined
				}
			/>

			{importResults !== null && (
				<div className="rounded-lg border bg-card p-4">
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-2 text-sm font-medium">
							<Layers className="h-4 w-4 text-muted-foreground" />
							<span>Import results</span>
						</div>
						<Button
							variant="ghost"
							size="icon"
							className="h-7 w-7"
							onClick={() => setImportResults(null)}
							aria-label="Dismiss import results"
						>
							<X className="h-4 w-4" />
						</Button>
					</div>

					{importResults.length === 0 ? (
						<p className="mt-2 text-xs text-muted-foreground">No compose stacks found on host.</p>
					) : (
						<div className="mt-3 divide-y rounded-md border">
							{importResults.map((entry) => (
								<div
									key={entry.id ?? entry.name}
									className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
								>
									<div className="min-w-0">
										<div className="flex items-center gap-2">
											{entry.status === "imported" ? (
												<CheckCircle2 className="h-3.5 w-3.5 text-success" />
											) : entry.status === "skipped" ? (
												<SkipForward className="h-3.5 w-3.5 text-muted-foreground" />
											) : (
												<AlertCircle className="h-3.5 w-3.5 text-destructive" />
											)}
											<span className="font-medium">{entry.name}</span>
											<Badge variant={importStatusBadge[entry.status]} className="text-[10px]">
												{entry.status}
											</Badge>
										</div>
										{entry.error && (
											<p className="mt-0.5 text-destructive">{entry.error}</p>
										)}
									</div>
									<span className="text-muted-foreground">
										{entry.services_count} service{entry.services_count === 1 ? "" : "s"}
									</span>
								</div>
							))}
						</div>
					)}
				</div>
			)}

			<div className="flex flex-wrap items-center gap-3">
				{!serverId && (
					<Select
						value={serverFilter}
						onValueChange={(value) => {
							setServerFilter(value);
							setPage(1);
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

				<div className="relative w-full sm:w-64">
					<Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						placeholder="Search stacks..."
						value={search}
						onChange={(e) => {
							setSearch(e.target.value);
							setPage(1);
						}}
						className="pl-8"
					/>
				</div>

				<Select
					value={statusFilter}
					onValueChange={(value) => {
						setStatusFilter(value);
						setPage(1);
					}}
				>
					<SelectTrigger className="w-36">
						<SelectValue placeholder="All statuses" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All statuses</SelectItem>
						<SelectItem value="running">Running</SelectItem>
						<SelectItem value="partial">Partial</SelectItem>
						<SelectItem value="stopped">Stopped</SelectItem>
					</SelectContent>
				</Select>
			</div>

			{stacksQuery.isLoading ? (
				<QueryState variant="loading" title="Loading stacks..." framed />
			) : stacksQuery.isError ? (
				<QueryState
					variant="error"
					title="Couldn't load stacks"
					description="The manager didn't answer."
					onRetry={() => void stacksQuery.refetch()}
					framed
				/>
			) : pagedStacks.length === 0 ? (
				<QueryState
					variant="empty"
					title="No stacks found"
					description={
						search || statusFilter !== "all"
							? "Try clearing your search or status filter."
							: "Create a new compose stack or import existing stacks from a server."
					}
					icon={Layers}
					framed
				/>
			) : (
				<div className="overflow-x-auto rounded-md border">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Name</TableHead>
								{!serverId && <TableHead>Server</TableHead>}
								<TableHead>Status</TableHead>
								<TableHead className="text-right">Services</TableHead>
								<TableHead>Deployed</TableHead>
								<TableHead className="w-10 text-right" />
							</TableRow>
						</TableHeader>
						<TableBody>
							{pagedStacks.map((stack) => {
								const online = serverOnlineMap.get(stack.server) ?? true;
								return (
									<TableRow
										key={stack.id}
										className={`cursor-pointer ${activeSelectedStack?.id === stack.id && isSheetOpen ? "bg-muted/50" : ""}`}
										onClick={() => openSheetFor(stack)}
									>
										<TableCell className="font-medium">
											<span className="flex items-center gap-2">
												{stack.name}
												{stack.source === "imported" && (
													<Badge variant="outline" className="text-[10px]">
														imported
													</Badge>
												)}
											</span>
										</TableCell>
										{!serverId && (
											<TableCell className="text-xs text-muted-foreground">
												{serverNameMap.get(stack.server) ?? "—"}
											</TableCell>
										)}
										<TableCell>
											<Badge variant={statusVariant[stack.status] ?? "secondary"}>
												{stack.status}
											</Badge>
										</TableCell>
										<TableCell className="text-right text-xs">
											{stack.services_count || "—"}
										</TableCell>
										<TableCell className="text-xs text-muted-foreground">
											{stack.deployed_at ? relativeTime(stack.deployed_at) : "—"}
										</TableCell>
										<TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
											<DropdownMenu>
												<DropdownMenuTrigger asChild>
													<Button
														variant="ghost"
														size="icon"
														className="h-7 w-7"
														aria-label={`Stack actions for ${stack.name}`}
													>
														<MoreHorizontal className="h-4 w-4" />
													</Button>
												</DropdownMenuTrigger>
												<DropdownMenuContent align="end">
													<DropdownMenuItem onClick={() => openSheetFor(stack)}>
														<PanelRightOpen className="mr-2 h-4 w-4" />
														Open stack
													</DropdownMenuItem>
													{canManage && (
														<>
															<DropdownMenuItem
																disabled={!online}
																onClick={() => openSheetFor(stack, "up")}
															>
																<Play className="mr-2 h-4 w-4" />
																Up
															</DropdownMenuItem>
															<DropdownMenuItem
																disabled={!online}
																onClick={() => openSheetFor(stack, "pull")}
															>
																<Download className="mr-2 h-4 w-4" />
																Pull images
															</DropdownMenuItem>
															<DropdownMenuItem
																disabled={!online}
																onClick={() => setDownTarget(stack)}
															>
																<Square className="mr-2 h-4 w-4" />
																Down…
															</DropdownMenuItem>
															<DropdownMenuSeparator />
															<DropdownMenuItem
																disabled={!online}
																onClick={() => setDeleteTarget(stack)}
																className="text-destructive focus:text-destructive"
															>
																<Trash2 className="mr-2 h-4 w-4" />
																Delete stack…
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
			)}

			<div className="flex flex-wrap items-center justify-between gap-2">
				<PerPageSelector
					value={perPage}
					onChange={(next) => {
						setPerPage(next);
						setPage(1);
					}}
				/>
				<PaginationControls
					page={safePage}
					totalPages={totalPages}
					totalItems={totalItems}
					onPageChange={setPage}
					label="stacks"
				/>
			</div>

			<StackSheet
				open={isSheetOpen}
				onOpenChange={handleSheetOpenChange}
				stacks={filteredStacks}
				selectedStack={activeSelectedStack}
				onSelectStack={setSelectedStack}
				serverNameMap={serverNameMap}
				serverOnlineMap={serverOnlineMap}
				initialOp={initialOp}
			/>

			{downTarget && (
				<StackDownConfirmDialog
					open={downTarget !== null}
					onOpenChange={(open) => {
						if (!open) setDownTarget(null);
					}}
					stackName={downTarget.name}
					serverName={serverNameMap.get(downTarget.server) ?? downTarget.server}
					servicesCount={downTarget.services_count}
					onConfirm={() => {
						const target = downTarget;
						setDownTarget(null);
						setSelectedStack(target);
						setSheetOpen(true);
						setInitialOp((prev) => ({ stackId: target.id, op: "down", nonce: (prev?.nonce ?? 0) + 1 }));
					}}
				/>
			)}

			{deleteTarget && (
				<StackDeleteConfirmDialog
					open={deleteTarget !== null}
					onOpenChange={(open) => {
						if (!open) setDeleteTarget(null);
					}}
					stackName={deleteTarget.name}
					serverName={serverNameMap.get(deleteTarget.server) ?? deleteTarget.server}
					source={deleteTarget.source}
					isPending={deleteMut.isPending}
					onConfirm={() => {
						const target = deleteTarget;
						deleteMut.mutate(target.id, {
							onSuccess: () => {
								setDeleteTarget(null);
								if (selectedStack?.id === target.id) {
									setSheetOpen(false);
									setSelectedStack(null);
								}
							},
						});
					}}
				/>
			)}
		</div>
	);
}
