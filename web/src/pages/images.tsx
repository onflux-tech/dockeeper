import { useEffect, useRef, useState } from "react";
import {
	ArrowDownAZ,
	ArrowDownUp,
	ArrowDownWideNarrow,
	ArrowUpAZ,
	ArrowUpNarrowWide,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	CircleAlert,
	CircleX,
	CloudOff,
	Download,
	Eraser,
	History,
	Info,
	Layers,
	Lock,
	Plus,
	Search,
	SearchX,
	Server,
	X,
} from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { ImageSelectionBar } from "@/components/images/image-selection-bar";
import { ImagesTable } from "@/components/images/images-table";
import { PruneDialog } from "@/components/images/prune-dialog";
import { RemoveImageDialog } from "@/components/images/remove-image-dialog";
import { RemoveImagesDialog } from "@/components/images/remove-images-dialog";
import { FleetTabs } from "@/components/servers/fleet-tabs";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { QueryState } from "@/components/ui/query-state";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useBackupPolicies } from "@/hooks/use-backups";
import { useContainerSummary } from "@/hooks/use-containers";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useHostAppSummary } from "@/hooks/use-host-inventory";
import { useImageRemove, useImagesList, type ImageListItem } from "@/hooks/use-images";
import { useListFilters } from "@/hooks/use-list-filters";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { useServers } from "@/hooks/use-servers";
import { fleetSubtitle } from "@/lib/fleet";
import { clockFromDate, compactBytes, plural } from "@/lib/format";
import {
	filterImages,
	IMAGE_SORT_LABELS,
	imageName,
	imageState,
	sortImages,
	type ImageSortKey,
	type ImageStateFilter,
} from "@/lib/image-view";
import { isFirstLoad } from "@/lib/query-state";
import { cn } from "@/lib/utils";
import { useCleanupStore } from "@/stores/cleanup-store";
import { usePullStore, type PullJob } from "@/stores/pull-store";
import type { ServerRecord } from "@/types/pocketbase";

const SEGMENTS: { key: ImageStateFilter; label: string }[] = [
	{ key: "all", label: "All" },
	{ key: "used", label: "In use" },
	{ key: "unused", label: "Unused" },
];
const DESC_FIRST: ImageSortKey[] = ["size", "in_use", "created"];
const MENU_SORT_KEYS: ImageSortKey[] = ["name", "id", "size", "in_use", "created"];
const CARD = "overflow-hidden rounded-[10px] border border-border bg-card";
const BANNER =
	"flex min-h-[31.5px] flex-wrap items-center gap-2 border-b border-warning/20 bg-warning/8 px-3 py-1.5 text-xs text-muted-foreground";

function parseSort(value: string): { key: ImageSortKey; dir: "asc" | "desc" } {
	const dir = value.startsWith("-") ? "desc" : "asc";
	const key = value.replace(/^-/, "");
	return { key: key in IMAGE_SORT_LABELS ? (key as ImageSortKey) : "size", dir };
}

function sortIcon(key: ImageSortKey, dir: "asc" | "desc") {
	if (key === "name" || key === "id") return dir === "asc" ? ArrowDownAZ : ArrowUpAZ;
	return dir === "asc" ? ArrowUpNarrowWide : ArrowDownWideNarrow;
}

function listed(names: string[]): string {
	return names.length > 1
		? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
		: (names[0] ?? "");
}

export default function ImagesPage() {
	const { filters, setSearch, setPage, setSort, setCustom } = useListFilters({
		defaultSort: "-size",
		searchFields: [],
		customFilters: { server: "server", state: "state" },
	});
	const [, setSearchParams] = useSearchParams();
	const canViewServers = useHasCapability("servers.view");
	const canManageServers = useHasCapability("servers.manage");
	const canViewContainers = useHasCapability("containers.view");
	const canViewApps = useHasCapability("host.apps.view");
	const canViewImages = useHasCapability("images.view");
	const canManage = useHasCapability("images.manage");
	const canViewHealth = useHasCapability("health.view");
	const canViewBackups = useHasCapability("backups.view");

	const imagesQuery = useImagesList(canViewImages);
	const serversQuery = useServers(canViewServers);
	const containerSummary = useContainerSummary(canViewContainers);
	const appSummary = useHostAppSummary(canViewApps);
	const healthChecks = useHealthChecks(undefined, 30_000, canViewHealth);
	const policies = useBackupPolicies(undefined, canViewBackups);
	useRealtime("images", undefined, canViewImages);

	const remove = useImageRemove();
	const openPull = usePullStore((state) => state.open);
	const startRemove = useCleanupStore((state) => state.startRemove);
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [pruning, setPruning] = useState(false);
	const [removingMany, setRemovingMany] = useState(false);
	const [removingOne, setRemovingOne] = useState<ImageListItem | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const target = event.target as HTMLElement | null;
			if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
			if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
			event.preventDefault();
			searchRef.current?.focus();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);

	const servers: ServerRecord[] = serversQuery.data ?? [];
	const byID = new Map(servers.map((server) => [server.id, server]));
	const serverName = (id: string) => byID.get(id)?.name ?? id;
	const offlineServers = servers.filter((server) => server.status === "offline");
	const offline = new Set(offlineServers.map((server) => server.id));
	const serverFilter = filters.custom.server ?? "all";
	const stateFilter = (filters.custom.state ?? "all") as ImageStateFilter;
	const query = filters.search;
	const { key: sortKey, dir } = parseSort(filters.sort);

	const images = imagesQuery.data;
	const scoped = filterImages(images ?? [], { state: "all", server: serverFilter, query });
	const matching = sortImages(
		filterImages(scoped, { state: stateFilter, server: "all", query: "" }),
		sortKey,
		dir,
		serverName,
	);
	const totalPages = Math.max(1, Math.ceil(matching.length / filters.perPage));
	const page = Math.min(filters.page, totalPages);
	const rows = matching.slice((page - 1) * filters.perPage, page * filters.perPage);
	const unused = matching.filter((image) => imageState(image) !== "used");
	const chosen = sortImages(
		(images ?? []).filter(
			(image) => selected.has(image.id) && !image.in_use && !offline.has(image.server),
		),
		"size",
		"desc",
		serverName,
	);
	const targets = serverFilter === "all" ? servers.map((server) => server.id) : [serverFilter];
	const hasFilters = !!query.trim() || serverFilter !== "all" || stateFilter !== "all";
	const chips = [
		{ label: query.trim(), clear: () => setSearch("") },
		{
			label: stateFilter === "all" ? "" : stateFilter === "used" ? "In use" : "Unused",
			clear: () => setCustom("state", "all"),
		},
		{
			label: serverFilter === "all" ? "" : serverName(serverFilter),
			clear: () => setCustom("server", "all"),
		},
	].filter((chip) => chip.label);
	const skipped = offlineServers.filter(
		(server) => serverFilter === "all" || server.id === serverFilter,
	);
	const silent = offlineServers.filter((server) =>
		matching.some((image) => image.server === server.id),
	);

	const pull = () =>
		openPull({
			ref: "",
			serverIDs: servers.map((server) => server.id),
			fleet: true,
			...(serverFilter === "all" ? {} : { selected: [serverFilter] }),
		});

	const clearFilters = () => {
		setSearch("");
		setSearchParams({}, { replace: true });
	};

	const sortBy = (key: ImageSortKey) => {
		const next =
			key === sortKey
				? dir === "asc"
					? "desc"
					: "asc"
				: DESC_FIRST.includes(key)
					? "desc"
					: "asc";
		setSort(next === "desc" ? `-${key}` : key);
	};

	const toggle = (id: string) =>
		setSelected((current) => {
			const next = new Set(current);
			if (!next.delete(id)) next.add(id);
			return next;
		});

	const toggleAll = (ids: string[], checked: boolean) =>
		setSelected((current) => {
			const next = new Set(current);
			for (const id of ids) {
				if (checked) next.add(id);
				else next.delete(id);
			}
			return next;
		});

	const confirmRemoveMany = () => {
		const started = startRemove(
			chosen.map((image) => ({
				server: { id: image.server, name: serverName(image.server) },
				image: { id: image.id, name: imageName(image), size: image.size },
			})),
		);
		setRemovingMany(false);
		if (started) setSelected(new Set());
	};

	const loading = isFirstLoad(imagesQuery) || (canViewServers && isFirstLoad(serversQuery));

	return (
		<div className="flex flex-col gap-6">
			<PageHeader
				title="Servers"
				subtitle={serversQuery.data ? fleetSubtitle(servers) : "Loading your fleet"}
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
				active="images"
				counts={{
					servers: serversQuery.data?.length,
					containers: containerSummary.data?.total,
					apps: appSummary.data?.total,
					images: images?.length,
					healthChecks: healthChecks.data?.length,
					backups: policies.data?.length,
				}}
			/>

			<div className="flex flex-wrap items-center gap-2">
				<div className="relative w-full sm:w-[280px]">
					<Search
						className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle"
						aria-hidden
					/>
					<Input
						ref={searchRef}
						aria-label="Search repository, tag or image ID"
						placeholder="Search repository, tag or image ID"
						className="h-8 bg-card pr-8 pl-8 text-[13px] md:text-[13px]"
						value={query}
						onChange={(event) => setSearch(event.target.value)}
					/>
					<kbd className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-[4px] border border-border bg-secondary px-[5px] font-mono text-[11px] text-muted-foreground">
						/
					</kbd>
				</div>
				<div className="flex gap-0.5 rounded-lg border border-border bg-card p-0.5">
					{SEGMENTS.map((segment) => (
						<button
							key={segment.key}
							type="button"
							aria-pressed={stateFilter === segment.key}
							className={cn(
								"flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
								stateFilter === segment.key
									? "bg-secondary text-foreground"
									: "text-muted-foreground",
							)}
							onClick={() => setCustom("state", segment.key)}
						>
							{segment.label}
							{images === undefined ? null : (
								<>
									{" "}
									<span
										className={cn(
											"font-mono text-[11px] font-normal",
											segment.key === "unused" ? "text-warning" : "text-subtle",
										)}
									>
										{filterImages(scoped, { state: segment.key, server: "all", query: "" }).length}
									</span>
								</>
							)}
						</button>
					))}
				</div>
				<Select value={serverFilter} onValueChange={(value) => setCustom("server", value)}>
					<SelectTrigger
						aria-label="Server"
						className="h-8 w-auto gap-1.5 px-2.5 text-xs font-medium text-muted-foreground data-[size=default]:h-8"
					>
						<Server className="size-[13px]" aria-hidden />
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">All servers</SelectItem>
						{servers.map((server) => (
							<SelectItem key={server.id} value={server.id}>
								{server.name}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							variant="outline"
							className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground has-[>svg]:px-2.5 data-[state=open]:border-primary data-[state=open]:bg-card xl:hidden"
						>
							<ArrowDownUp className="size-[13px]" />
							Sort: {IMAGE_SORT_LABELS[sortKey]}
							<ChevronDown className="size-[13px]" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						align="start"
						className="flex w-[220px] flex-col gap-0.5 rounded-[10px] border-border-strong bg-popover p-1.5 shadow-menu"
					>
						<DropdownMenuLabel className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-normal text-subtle">
							Sort by
						</DropdownMenuLabel>
						{MENU_SORT_KEYS.map((key) => {
							const current = key === sortKey;
							const Icon = sortIcon(key, dir);
							return (
								<DropdownMenuItem
									key={key}
									className={cn("h-8", current && "bg-white/5")}
									onSelect={() => sortBy(key)}
								>
									<span className="flex-1">{key === "id" ? "ID" : IMAGE_SORT_LABELS[key]}</span>
									{current ? <Icon className="size-[15px] text-primary!" aria-hidden /> : null}
								</DropdownMenuItem>
							);
						})}
						<DropdownMenuSeparator className="bg-border-strong" />
						<p className="px-2.5 pt-1 pb-1.5 text-[11px] text-subtle">
							Pick the current one again to flip the order.
						</p>
					</DropdownMenuContent>
				</DropdownMenu>
				{canManage ? (
					<div className="ml-auto flex items-center gap-2">
						<Button
							variant="ghost"
							className="h-9 gap-2 px-3.5 text-sm has-[>svg]:px-3.5"
							disabled={targets.length === 0}
							onClick={() => setPruning(true)}
						>
							<Eraser className="size-4" />
							Prune…
						</Button>
						<Button
							variant="secondary"
							className="h-9 gap-2 px-3.5 text-sm has-[>svg]:px-3.5"
							disabled={servers.length === 0}
							onClick={pull}
						>
							<Download className="size-4" />
							Pull image
						</Button>
					</div>
				) : null}
			</div>

			<PullFailures serverName={serverName} />

			{loading ? (
				<LoadingImages />
			) : images === undefined ? (
				<div className={cn(CARD, "flex min-h-[236px] items-center justify-center")}>
					<QueryState
						variant="error"
						icon={CircleAlert}
						title="Couldn't load images"
						description="The manager didn't answer."
						onRetry={() => void imagesQuery.refetch()}
					/>
				</div>
			) : images.length === 0 ? (
				<div className={cn(CARD, "flex min-h-[236px] items-center justify-center px-5 py-6")}>
					<QueryState
						variant="empty"
						icon={Layers}
						title="No images yet"
						description="Images appear when a server pulls or builds them."
						action={
							canManage ? (
								<Button className="h-8 gap-2 px-3.5 text-[13px]" onClick={pull}>
									<Download className="size-3.5" />
									Pull image
								</Button>
							) : undefined
						}
						footer={canManage ? "Pull image can target several servers at once." : undefined}
					/>
				</div>
			) : matching.length === 0 && hasFilters ? (
				<div className={cn(CARD, "flex min-h-[236px] items-center justify-center px-5 py-6")}>
					<QueryState
						variant="empty"
						icon={SearchX}
						title="No images match your filters"
						description={
							<span className="flex flex-wrap items-center justify-center gap-1.5">
								{chips.map((chip) => (
									<span
										key={chip.label}
										className="flex max-w-full items-center gap-1 rounded border border-border py-0.5 pr-1 pl-1.5 text-[11px] text-muted-foreground"
									>
										<span className="min-w-0 truncate">{chip.label}</span>
										<button
											type="button"
											className="shrink-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
											aria-label={`Remove filter ${chip.label}`}
											onClick={chip.clear}
										>
											<X className="size-[11px]" aria-hidden />
										</button>
									</span>
								))}
							</span>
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
				<div className={CARD}>
					{imagesQuery.isError ? (
						<div className={BANNER}>
							<CloudOff className="size-[13px] shrink-0 text-warning" aria-hidden />
							<span>
								Couldn't refresh · showing the list from{" "}
								{clockFromDate(new Date(imagesQuery.dataUpdatedAt).toISOString())}
							</span>
							<span className="flex-1" />
							<button
								type="button"
								className="rounded-sm font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => void imagesQuery.refetch()}
							>
								Retry
							</button>
						</div>
					) : null}
					{silent.length > 0 ? (
						<div className={BANNER}>
							<History className="size-[13px] shrink-0 text-warning" aria-hidden />
							<span className="min-w-0 wrap-anywhere">
								{silent.length === 1 && silent[0]
									? `${silent[0].name} offline since ${clockFromDate(silent[0].last_seen)}`
									: `${silent.length} servers offline: ${listed(silent.map((server) => server.name))}`}
							</span>
						</div>
					) : null}
					<ImagesTable
						rows={rows}
						serverName={serverName}
						offline={offline}
						selected={selected}
						canManage={canManage}
						sort={sortKey}
						dir={dir}
						onSort={sortBy}
						onToggle={toggle}
						onToggleAll={toggleAll}
						onRemove={setRemovingOne}
					/>
					{skipped.length > 0 && canManage ? (
						<div className="flex min-h-[31.5px] items-center gap-1.5 border-t border-border px-3 text-[11px] text-subtle">
							<Lock className="size-3 shrink-0" aria-hidden />
							<span>
								Pull, remove and prune skip {listed(skipped.map((server) => server.name))}
							</span>
						</div>
					) : null}
					{imagesQuery.isError ? (
						<div className="flex min-h-[31.5px] items-center gap-1.5 border-t border-border px-3 text-[11px] text-subtle">
							<Info className="size-3 shrink-0" aria-hidden />
							<span>
								Tried {plural(imagesQuery.failureCount || 1, "time")} · the next live update retries
								it
							</span>
						</div>
					) : null}
					<div className="flex min-h-[43.5px] items-center gap-3 border-t border-border px-4 py-1.5">
						<span className="min-w-0 flex-1 text-xs text-subtle">
							Showing {rows.length} of {matching.length} images on{" "}
							{new Set(matching.map((image) => image.server)).size} server
							{new Set(matching.map((image) => image.server)).size === 1 ? "" : "s"} · sorted by{" "}
							{IMAGE_SORT_LABELS[sortKey].toLowerCase()} · {unused.length} unused take{" "}
							{compactBytes(unused.reduce((sum, image) => sum + image.size, 0))}
						</span>
						<Button
							variant="outline"
							className="size-7 rounded-md p-0"
							aria-label="Previous page"
							disabled={page <= 1}
							onClick={() => setPage(page - 1)}
						>
							<ChevronLeft className="size-3.5" />
						</Button>
						<Button
							variant="outline"
							className="size-7 rounded-md p-0"
							aria-label="Next page"
							disabled={page >= totalPages}
							onClick={() => setPage(page + 1)}
						>
							<ChevronRight className="size-3.5" />
						</Button>
					</div>
				</div>
			)}

			<ImageSelectionBar
				images={canManage ? chosen : []}
				onRemove={() => setRemovingMany(true)}
				onClear={() => setSelected(new Set())}
			/>

			<PruneDialog open={pruning} serverIDs={targets} onOpenChange={setPruning} />
			{removingMany && chosen.length > 0 ? (
				<RemoveImagesDialog
					images={chosen}
					serverName={serverName}
					onClose={() => setRemovingMany(false)}
					onConfirm={confirmRemoveMany}
				/>
			) : null}
			<RemoveImageDialog
				image={
					removingOne
						? {
								name: imageName(removingOne),
								serverName: serverName(removingOne.server),
								size: removingOne.size,
							}
						: null
				}
				onClose={() => setRemovingOne(null)}
				onConfirm={() => {
					if (!removingOne) return;
					remove.mutate({ id: removingOne.id, force: true });
					setRemovingOne(null);
				}}
			/>
		</div>
	);
}

function latestFailure(jobs: Record<string, PullJob>): PullJob[] | null {
	const grouped = new Map<string, PullJob[]>();
	for (const job of Object.values(jobs)) {
		grouped.set(job.ref, [...(grouped.get(job.ref) ?? []), job]);
	}
	const ended = (group: PullJob[]) => Math.max(...group.map((job) => job.endedAt ?? 0));
	const failing = [...grouped.values()]
		.filter(
			(group) =>
				group.every((job) => job.phase !== "pulling") &&
				group.some((job) => job.phase === "failed"),
		)
		.sort((a, b) => ended(b) - ended(a));
	return failing[0] ?? null;
}

function PullFailures({ serverName }: { serverName: (id: string) => string }) {
	const jobs = usePullStore((state) => state.jobs);
	const start = usePullStore((state) => state.start);
	const group = latestFailure(jobs);
	if (!group) return null;
	const failed = group.filter((job) => job.phase === "failed");

	return (
		<div
			role="alert"
			className="flex flex-col gap-1.5 border-l-2 border-destructive bg-destructive/6 px-3.5 py-2.5"
		>
			<div className="flex items-center gap-1.5">
				<CircleX className="size-[13px] shrink-0 text-destructive" aria-hidden />
				<span className="flex-1 text-[13px] font-semibold">
					Pull finished with errors · {group.length - failed.length} of {group.length}
				</span>
				<button
					type="button"
					className="rounded-sm text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={() =>
						start(
							failed.map((job) => job.serverID),
							failed[0]?.ref ?? "",
						)
					}
				>
					Try again
				</button>
			</div>
			{failed.map((job) => (
				<p key={job.serverID} className="font-mono text-[11px] wrap-anywhere text-muted-foreground">
					{serverName(job.serverID)}: {job.error}
				</p>
			))}
		</div>
	);
}

function LoadingImages() {
	return (
		<div className={CARD}>
			<QueryState variant="loading" title="Loading images">
				<div className="flex h-[34px] items-center gap-3 bg-background px-4 text-xs font-medium text-subtle">
					<span className="flex-1">Image</span>
					<span className="w-[84px]">Server</span>
					<span className="w-[52px]">Size</span>
					<span className="w-[52px]">In use</span>
				</div>
				{Array.from({ length: 5 }).map((_, index) => (
					<div
						key={index}
						className="flex h-[43.5px] items-center gap-3 border-t border-border px-4"
					>
						<span className="flex-1">
							<Skeleton className="h-2 w-24" />
						</span>
						<Skeleton className="h-2 w-[72px]" />
						<Skeleton className="h-2 w-10" />
						<Skeleton className="h-2 w-8" />
					</div>
				))}
			</QueryState>
		</div>
	);
}
