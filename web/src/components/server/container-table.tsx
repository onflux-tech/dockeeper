import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router";
import {
	MoreHorizontal,
	Play,
	RotateCcw,
	Square,
	Pause,
	CirclePlay,
	Trash2,
	ArrowDownToLine,
	ArrowUpCircle,
	Tag,
	Plus,
	ChevronRight,
	ChevronDown,
	Layers,
} from "lucide-react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { SortableHead } from "@/components/ui/sortable-head";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	CascadeDeleteDialog,
	type ContainerCascadeOptions,
	type RemoveContainerItem,
} from "@/components/cascade-delete-dialog";
import { BatchProgressDialog } from "@/components/batch-progress-dialog";
import { TagBadge } from "@/components/tag-badge";
import {
	useContainerActions,
	useRemoveContainerWithCascade,
	executeBulkRemoveWithCascade,
} from "@/hooks/use-container-actions";
import { useBatchSubmit } from "@/hooks/use-batch";
import { useHasCapability } from "@/hooks/use-permissions";
import { useBulkApplyTag, useBulkRemoveTag, useTagNames, useTags } from "@/hooks/use-tags";
import { formatUptimeFromDate, formatBytes } from "@/lib/format";
import type { SortDir, SortKey } from "@/lib/container-constants";
import type { ContainerRecord, HealthCheckRecord } from "@/types/pocketbase";

interface ContainerTableProps {
	containers: ContainerRecord[];
	isLoading: boolean;
	showServer?: boolean;
	sortKey: SortKey;
	sortDir: SortDir;
	onSortChange: (key: SortKey) => void;
	serverStatus?: Record<string, string>;
	serverNames?: Record<string, string>;
	healthChecks?: HealthCheckRecord[];
	groupByStack?: boolean;
	onSelectContainer?: (container: ContainerRecord) => void;
}

// ── Constants ────────────────────────────────────────────────────────────────

const statusColors: Record<string, "default" | "secondary" | "destructive"> = {
	running: "default",
	exited: "secondary",
	created: "secondary",
	restarting: "default",
	paused: "secondary",
	dead: "destructive",
	removing: "destructive",
	removed: "destructive",
};

// ── Component ────────────────────────────────────────────────────────────────

export function ContainerTable({
	containers,
	isLoading,
	showServer,
	sortKey,
	sortDir,
	onSortChange,
	serverStatus,
	serverNames,
	healthChecks,
	groupByStack = false,
	onSelectContainer,
}: ContainerTableProps) {
	const [pickedIds, setPickedIds] = useState<Set<string>>(new Set());
	const [removeTarget, setRemoveTarget] = useState<{
		ids: string[];
		name: string;
		items: RemoveContainerItem[];
	} | null>(null);
	const [updateTarget, setUpdateTarget] = useState<string | null>(null);
	const [bulkLoading, setBulkLoading] = useState(false);
	const [collapsedStacks, setCollapsedStacks] = useState<Set<string>>(new Set());
	const [bulkTagOpen, setBulkTagOpen] = useState(false);
	const [bulkTagSearch, setBulkTagSearch] = useState("");

	const canManageContainers = useHasCapability("containers.manage");
	const canManageTags = useHasCapability("tags.manage");
	const actions = useContainerActions();
	const removeCascade = useRemoveContainerWithCascade();
	const batchSubmit = useBatchSubmit();
	const bulkApplyTag = useBulkApplyTag();
	const bulkRemoveTag = useBulkRemoveTag();
	const [batchJobId, setBatchJobId] = useState<string | null>(null);
	const [batchAction, setBatchAction] = useState("");
	const [batchDialogOpen, setBatchDialogOpen] = useState(false);

	const { data: tagsData } = useTags("container");
	const { data: tagNamesData } = useTagNames("container");
	const allTags = tagsData?.items ?? [];
	const allTagNames = tagNamesData?.items ?? [];

	const tagsByContainer = new Map<string, typeof allTags>();
	for (const tag of allTags) {
		const existing = tagsByContainer.get(tag.resource_id) ?? [];
		existing.push(tag);
		tagsByContainer.set(tag.resource_id, existing);
	}

	const healthByContainer = new Map<string, HealthCheckRecord>();
	for (const hc of healthChecks ?? []) {
		if (hc.container) {
			healthByContainer.set(hc.container, hc);
		}
	}

	// Container name map for batch progress dialog.
	const containerNameMap = new Map(containers.map((c) => [c.id, c.name]));

	// ── Data is pre-sorted and pre-filtered by parent ───────────────────
	const processed = containers;

	const selected = useMemo(() => {
		const visible = new Set(containers.map((c) => c.id));
		return new Set([...pickedIds].filter((id) => visible.has(id)));
	}, [pickedIds, containers]);

	// ── Selection helpers ────────────────────────────────────────────────
	const allSelected = processed.length > 0 && processed.every((c) => selected.has(c.id));

	const selectedOffline = processed.some(
		(c) => selected.has(c.id) && isServerOffline(c, serverStatus),
	);

	function toggleAll() {
		if (allSelected) {
			setPickedIds(new Set());
		} else {
			setPickedIds(new Set(processed.map((c) => c.id)));
		}
	}

	function toggleOne(id: string) {
		setPickedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}

	function removeItem(container: ContainerRecord): RemoveContainerItem {
		return {
			id: container.id,
			name: container.name,
			serverName: serverNames?.[container.server],
			status: container.status,
		};
	}

	// ── Bulk action via batch API ───────────────────────────────────────
	async function handleBulk(action: "start" | "stop" | "restart" | "remove") {
		const ids = [...selected];
		if (action === "remove") {
			const items = containers.filter((c) => selected.has(c.id)).map(removeItem);
			setRemoveTarget({
				ids: items.map((item) => item.id),
				name: items.length === 1 ? items[0].name : `${items.length} containers`,
				items,
			});
			return;
		}
		setBulkLoading(true);
		try {
			const result = await batchSubmit.mutateAsync({
				action,
				container_ids: ids,
			});
			setBatchJobId(result.job_id);
			setBatchAction(action);
			setBatchDialogOpen(true);
			setPickedIds(new Set());
		} catch {
			toast.error(`Failed to submit batch ${action}`);
		} finally {
			setBulkLoading(false);
		}
	}

	async function confirmRemove(cascadeOptions: ContainerCascadeOptions) {
		if (!removeTarget) return;
		if (removeTarget.ids.length === 1) {
			removeCascade.mutate({
				containerId: removeTarget.ids[0],
				cascadeOptions,
			});
		} else {
			setBulkLoading(true);
			const { succeeded, failed } = await executeBulkRemoveWithCascade(
				removeTarget.ids,
				cascadeOptions,
			);
			setBulkLoading(false);
			if (failed === 0) {
				toast.success(`Removed ${succeeded} containers`);
			} else {
				toast.warning(`Remove: ${succeeded} succeeded, ${failed} failed`);
			}
		}
		setPickedIds(new Set());
		setRemoveTarget(null);
	}

	// ── Loading skeleton ─────────────────────────────────────────────────
	if (isLoading) {
		return (
			<div className="flex flex-col gap-3">
				<div className="flex gap-2">
					<Skeleton className="h-9 w-64" />
					<Skeleton className="h-9 w-32" />
				</div>
				<div className="rounded-md border overflow-x-auto">
					<Table>
						<TableHeader>
							<TableRow>
								{Array.from({ length: 7 }).map((_, i) => (
									<TableHead key={i}>
										<Skeleton className="h-4 w-16" />
									</TableHead>
								))}
							</TableRow>
						</TableHeader>
						<TableBody>
							{Array.from({ length: 5 }).map((_, i) => (
								<TableRow key={i}>
									{Array.from({ length: 7 }).map((_, j) => (
										<TableCell key={j}>
											<Skeleton className="h-4 w-full" />
										</TableCell>
									))}
								</TableRow>
							))}
						</TableBody>
					</Table>
				</div>
			</div>
		);
	}

	const colCount = (showServer ? 11 : 10) + 1;

	const selectedIds = [...selected];
	const selectedServerCount = new Set(
		processed.filter((c) => selected.has(c.id)).map((c) => c.server),
	).size;

	const selectedTagCounts = new Map<string, number>();
	for (const cid of selectedIds) {
		for (const t of tagsByContainer.get(cid) ?? []) {
			selectedTagCounts.set(t.name, (selectedTagCounts.get(t.name) ?? 0) + 1);
		}
	}
	const trimmedBulkTag = bulkTagSearch.trim();
	const filteredBulkTags = allTagNames.filter((t) =>
		t.name.toLowerCase().includes(trimmedBulkTag.toLowerCase()),
	);
	const canCreateBulkTag =
		trimmedBulkTag !== "" &&
		!allTagNames.some((t) => t.name.toLowerCase() === trimmedBulkTag.toLowerCase());
	const removableSharedTags = [...selectedTagCounts.entries()]
		.filter(([, count]) => count === selectedIds.length)
		.map(([name]) => name);

	const groupedStacks = groupByStack
		? (() => {
				const groups = new Map<string, ContainerRecord[]>();
				for (const c of processed) {
					const labels = c.labels as Record<string, unknown> | undefined;
					const stack =
						typeof labels?.["com.docker.compose.project"] === "string" &&
						labels["com.docker.compose.project"]
							? (labels["com.docker.compose.project"] as string)
							: "";
					const arr = groups.get(stack) ?? [];
					arr.push(c);
					groups.set(stack, arr);
				}
				return [...groups.entries()].sort(([a], [b]) => {
					if (!a) return 1;
					if (!b) return -1;
					return a.localeCompare(b);
				});
			})()
		: null;

	function toggleStack(stackKey: string) {
		setCollapsedStacks((prev) => {
			const next = new Set(prev);
			if (next.has(stackKey)) next.delete(stackKey);
			else next.add(stackKey);
			return next;
		});
	}

	function renderContainerRow(c: ContainerRecord) {
		const hc = healthByContainer.get(c.id);
		const hasDesiredDrift =
			c.desired_state &&
			c.desired_state !== "none" &&
			((c.desired_state === "running" && c.status !== "running") ||
				(c.desired_state === "stopped" && c.status === "running"));

		return (
			<TableRow
				key={c.id}
				className={onSelectContainer ? "cursor-pointer hover:bg-muted/40" : undefined}
				onClick={(e) => {
					if (!onSelectContainer) return;
					const target = e.target as HTMLElement;
					if (target.closest("button, a, input, [role='checkbox'], [role='menuitem']")) {
						return;
					}
					onSelectContainer(c);
				}}
			>
				<TableCell>
					<Checkbox checked={selected.has(c.id)} onCheckedChange={() => toggleOne(c.id)} />
				</TableCell>
				<TableCell>
					<div className="flex flex-wrap items-center gap-1.5">
						<Badge variant={statusColors[c.status] ?? "secondary"}>{c.status}</Badge>
						{hasDesiredDrift && (
							<Badge variant="outline" className="border-warning text-[10px] text-warning">
								desired: {c.desired_state}
							</Badge>
						)}
					</div>
				</TableCell>
				<TableCell className="overflow-hidden text-sm font-medium">
					<div className="flex items-center gap-1.5">
						<Link to={`/containers/${c.id}`} className="truncate hover:underline">
							{c.name}
						</Link>
						{c.update_available && (
							<Badge
								variant="outline"
								className="shrink-0 gap-1 border-warning text-[10px] text-warning"
							>
								<ArrowUpCircle className="h-2.5 w-2.5" />
								update available
							</Badge>
						)}
					</div>
				</TableCell>
				<TableCell className="whitespace-nowrap text-xs text-muted-foreground">
					{c.status === "running" ? formatUptimeFromDate(c.started_at) : "—"}
				</TableCell>
				<TableCell className="text-xs font-medium tabular-nums">
					{c.current_cpu != null && c.current_cpu > 0 ? `${c.current_cpu.toFixed(1)}%` : "—"}
				</TableCell>
				<TableCell className="text-xs tabular-nums text-muted-foreground">
					{c.current_ram != null && c.current_ram > 0 ? formatBytes(c.current_ram) : "—"}
				</TableCell>
				<TableCell className="text-sm text-muted-foreground">
					<div className="line-clamp-1 min-w-36 break-all whitespace-normal" title={c.image}>
						{c.image}
					</div>
				</TableCell>
				<TableCell className="text-xs">
					{hc ? (
						<Badge
							variant={
								hc.last_status === "healthy"
									? "default"
									: hc.last_status === "unhealthy"
										? "destructive"
										: "secondary"
							}
							className="text-[10px]"
						>
							{hc.last_status || "unknown"}
						</Badge>
					) : (
						<span className="text-muted-foreground">—</span>
					)}
				</TableCell>
				<TableCell>
					{(tagsByContainer.get(c.id)?.length ?? 0) > 0 ? (
						<div className="flex flex-wrap gap-1">
							{tagsByContainer.get(c.id)!.map((tag) => (
								<TagBadge key={tag.id} name={tag.name} color={tag.color} />
							))}
						</div>
					) : (
						<span className="text-xs text-muted-foreground">—</span>
					)}
				</TableCell>
				{showServer && (
					<TableCell className="truncate text-sm text-muted-foreground">
						{serverNames?.[c.server] ?? c.server}
					</TableCell>
				)}
				<TableCell>
					<RowActions
						container={c}
						actions={actions}
						serverOnline={!isServerOffline(c, serverStatus)}
						canManage={canManageContainers}
						onRemove={() => setRemoveTarget({ ids: [c.id], name: c.name, items: [removeItem(c)] })}
						onUpdate={() => setUpdateTarget(c.id)}
					/>
				</TableCell>
			</TableRow>
		);
	}

	return (
		<div className="flex flex-col gap-3">
			{selected.size > 0 && (
				<div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
					<span className="font-medium">
						{showServer && selectedServerCount > 1
							? `${selected.size} selected on ${selectedServerCount} servers`
							: `${selected.size} selected`}
					</span>
					{canManageContainers && (
						<>
							<BulkActionButton
								variant="outline"
								disabled={bulkLoading}
								offline={selectedOffline}
								onClick={() => handleBulk("start")}
							>
								<Play className="mr-1 h-3 w-3" /> Start
							</BulkActionButton>
							<BulkActionButton
								variant="outline"
								disabled={bulkLoading}
								offline={selectedOffline}
								onClick={() => handleBulk("stop")}
							>
								<Square className="mr-1 h-3 w-3" /> Stop
							</BulkActionButton>
							<BulkActionButton
								variant="outline"
								disabled={bulkLoading}
								offline={selectedOffline}
								onClick={() => handleBulk("restart")}
							>
								<RotateCcw className="mr-1 h-3 w-3" /> Restart
							</BulkActionButton>
							<BulkActionButton
								variant="destructive"
								disabled={bulkLoading}
								offline={selectedOffline}
								onClick={() => handleBulk("remove")}
							>
								<Trash2 className="mr-1 h-3 w-3" /> Remove
							</BulkActionButton>
						</>
					)}
					{canManageTags && (
						<Popover open={bulkTagOpen} onOpenChange={setBulkTagOpen}>
							<PopoverTrigger asChild>
								<Button size="sm" variant="outline">
									<Tag className="mr-1 h-3 w-3" />
									Tag
								</Button>
							</PopoverTrigger>
							<PopoverContent className="w-64 p-2" align="start">
								<p className="mb-2 text-xs font-medium text-muted-foreground">
									Tag {selected.size} containers
								</p>
								<Input
									placeholder="Search or create tag"
									value={bulkTagSearch}
									onChange={(e) => setBulkTagSearch(e.target.value)}
									className="mb-2 h-8 text-xs"
								/>
								<div className="max-h-40 overflow-y-auto">
									{filteredBulkTags.map((t) => {
										const countOnSelected = selectedTagCounts.get(t.name) ?? 0;
										return (
											<button
												key={t.name}
												type="button"
												className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-xs hover:bg-accent"
												onClick={() => {
													bulkApplyTag.mutate({
														tag: t.name,
														color: t.color,
														resource_type: "container",
														resource_ids: selectedIds,
													});
													setBulkTagOpen(false);
													setBulkTagSearch("");
												}}
											>
												<span
													className="h-2.5 w-2.5 rounded-full"
													style={{ backgroundColor: t.color }}
												/>
												<span>{t.name}</span>
												<span className="ml-auto text-muted-foreground">
													{countOnSelected === 0
														? "on none"
														: `on ${countOnSelected} of ${selectedIds.length}`}
												</span>
											</button>
										);
									})}
									{canCreateBulkTag && (
										<button
											type="button"
											className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-xs hover:bg-accent"
											onClick={() => {
												bulkApplyTag.mutate({
													tag: trimmedBulkTag,
													color: "#3b82f6",
													resource_type: "container",
													resource_ids: selectedIds,
												});
												setBulkTagOpen(false);
												setBulkTagSearch("");
											}}
										>
											<Plus className="h-3 w-3" />
											Create &quot;{trimmedBulkTag}&quot;
										</button>
									)}
								</div>
								{removableSharedTags.length > 0 && (
									<div className="mt-2 border-t pt-2">
										{removableSharedTags.map((tagName) => (
											<button
												key={tagName}
												type="button"
												className="flex w-full items-center gap-2 rounded-sm px-2 py-1 text-xs text-destructive hover:bg-destructive/10"
												onClick={() => {
													bulkRemoveTag.mutate({
														tag: tagName,
														resource_type: "container",
														resource_ids: selectedIds,
													});
													setBulkTagOpen(false);
												}}
											>
												Remove {tagName} from all {selectedIds.length}
											</button>
										))}
									</div>
								)}
							</PopoverContent>
						</Popover>
					)}
					<Button size="sm" variant="ghost" onClick={() => setPickedIds(new Set())}>
						Clear
					</Button>
				</div>
			)}

			<div className="rounded-md border">
				<Table className="min-w-[820px]">
					<TableHeader>
						<TableRow>
							<TableHead className="w-10">
								<Checkbox checked={allSelected} onCheckedChange={toggleAll} />
							</TableHead>
							<SortableHead
								className="w-24"
								label="Status"
								sortKey="status"
								currentKey={sortKey}
								currentDir={sortDir}
								onToggle={onSortChange}
							/>
							<SortableHead
								className="min-w-[140px]"
								label="Name"
								sortKey="name"
								currentKey={sortKey}
								currentDir={sortDir}
								onToggle={onSortChange}
							/>
							<SortableHead
								className="w-24"
								label="Uptime"
								sortKey="uptime"
								currentKey={sortKey}
								currentDir={sortDir}
								onToggle={onSortChange}
							/>
							<SortableHead
								className="w-16"
								label="CPU%"
								sortKey="cpu"
								currentKey={sortKey}
								currentDir={sortDir}
								onToggle={onSortChange}
							/>
							<SortableHead
								className="w-20"
								label="RAM"
								sortKey="ram"
								currentKey={sortKey}
								currentDir={sortDir}
								onToggle={onSortChange}
							/>
							<SortableHead
								className="min-w-[160px]"
								label="Image"
								sortKey="image"
								currentKey={sortKey}
								currentDir={sortDir}
								onToggle={onSortChange}
							/>
							<TableHead className="w-24">Health</TableHead>
							<TableHead className="w-28">Tags</TableHead>
							{showServer && <TableHead className="w-32">Server</TableHead>}
							<TableHead className="w-10" />
						</TableRow>
					</TableHeader>
					<TableBody>
						{processed.length === 0 ? (
							<TableRow>
								<TableCell colSpan={colCount} className="py-8 text-center text-muted-foreground">
									No containers found.
								</TableCell>
							</TableRow>
						) : groupedStacks ? (
							groupedStacks.map(([stackName, items]) => {
								const stackKey = stackName || "__none__";
								const isCollapsed = collapsedStacks.has(stackKey);
								const runningCount = items.filter((c) => c.status === "running").length;
								const hasUpdate = items.some((c) => c.update_available);
								return (
									<Fragment key={`stack-${stackKey}`}>
										<TableRow
											className="cursor-pointer bg-muted/30 hover:bg-muted/50"
											onClick={() => toggleStack(stackKey)}
										>
											<TableCell colSpan={colCount}>
												<div className="flex items-center gap-2 text-xs font-medium">
													{isCollapsed ? (
														<ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
													) : (
														<ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
													)}
													<Layers className="h-3.5 w-3.5 text-muted-foreground" />
													<span>{stackName || "No stack"}</span>
													<Badge variant="outline" className="text-[10px]">
														{stackName ? "Stack" : "Standalone"}
													</Badge>
													<span className="text-muted-foreground">
														{runningCount}/{items.length} running
													</span>
													{hasUpdate && (
														<Badge
															variant="outline"
															className="border-warning text-[10px] text-warning"
														>
															update available
														</Badge>
													)}
												</div>
											</TableCell>
										</TableRow>
										{!isCollapsed && items.map((c) => renderContainerRow(c))}
									</Fragment>
								);
							})
						) : (
							processed.map((c) => renderContainerRow(c))
						)}
					</TableBody>
				</Table>
			</div>

			{removeTarget && (
				<CascadeDeleteDialog
					open={removeTarget !== null}
					onOpenChange={(open) => {
						if (!open) setRemoveTarget(null);
					}}
					entityType="container"
					entityId={removeTarget.ids[0]}
					entityIds={removeTarget.ids}
					entityName={removeTarget.name}
					serverName={removeTarget.items[0]?.serverName}
					items={removeTarget.items}
					onConfirm={confirmRemove}
				/>
			)}

			{/* Update confirmation dialog */}
			<AlertDialog
				open={updateTarget !== null}
				onOpenChange={(open) => {
					if (!open) setUpdateTarget(null);
				}}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Update container?</AlertDialogTitle>
						<AlertDialogDescription>
							This will pull the latest image and recreate the container. The container will be
							briefly unavailable during the update.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								if (updateTarget) actions.update.mutate(updateTarget);
								setUpdateTarget(null);
							}}
						>
							Update
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{/* Batch progress dialog */}
			<BatchProgressDialog
				jobId={batchJobId}
				action={batchAction}
				open={batchDialogOpen}
				onOpenChange={(open) => {
					setBatchDialogOpen(open);
					if (!open) setBatchJobId(null);
				}}
				containerNames={containerNameMap}
			/>
		</div>
	);
}

// ── Subcomponents ────────────────────────────────────────────────────────────

function BulkActionButton({
	variant,
	disabled,
	offline,
	onClick,
	children,
}: {
	variant: "outline" | "destructive";
	disabled: boolean;
	offline: boolean;
	onClick: () => void;
	children: React.ReactNode;
}) {
	const btn = (
		<Button size="sm" variant={variant} disabled={disabled || offline} onClick={onClick}>
			{children}
		</Button>
	);
	if (!offline) return btn;
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<span className="inline-flex">{btn}</span>
			</TooltipTrigger>
			<TooltipContent side="bottom">Server is offline</TooltipContent>
		</Tooltip>
	);
}

function isServerOffline(
	container: ContainerRecord,
	serverStatus?: Record<string, string>,
): boolean {
	return serverStatus?.[container.server] === "offline";
}

function RowActions({
	container,
	actions,
	serverOnline,
	canManage,
	onRemove,
	onUpdate,
}: {
	container: ContainerRecord;
	actions: ReturnType<typeof useContainerActions>;
	serverOnline: boolean;
	canManage: boolean;
	onRemove: () => void;
	onUpdate: () => void;
}) {
	const isRunning = container.status === "running";
	const isPaused = container.status === "paused";
	const isStopped = container.status === "exited" || container.status === "created";

	if (!canManage) {
		return null;
	}

	if (!serverOnline) {
		return (
			<Tooltip>
				<TooltipTrigger asChild>
					<span className="inline-flex">
						<Button variant="ghost" size="icon" className="h-8 w-8" disabled aria-label="Actions">
							<MoreHorizontal className="h-4 w-4" />
						</Button>
					</span>
				</TooltipTrigger>
				<TooltipContent side="bottom">Server is offline</TooltipContent>
			</Tooltip>
		);
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Actions">
					<MoreHorizontal className="h-4 w-4" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				{isStopped && (
					<DropdownMenuItem onClick={() => actions.start.mutate(container.id)}>
						<Play className="mr-2 h-4 w-4" />
						Start
					</DropdownMenuItem>
				)}
				{isRunning && (
					<>
						<DropdownMenuItem onClick={() => actions.stop.mutate(container.id)}>
							<Square className="mr-2 h-4 w-4" />
							Stop
						</DropdownMenuItem>
						<DropdownMenuItem onClick={() => actions.pause.mutate(container.id)}>
							<Pause className="mr-2 h-4 w-4" />
							Pause
						</DropdownMenuItem>
					</>
				)}
				{isPaused && (
					<DropdownMenuItem onClick={() => actions.unpause.mutate(container.id)}>
						<CirclePlay className="mr-2 h-4 w-4" />
						Unpause
					</DropdownMenuItem>
				)}
				<DropdownMenuItem onClick={() => actions.restart.mutate(container.id)}>
					<RotateCcw className="mr-2 h-4 w-4" />
					Restart
				</DropdownMenuItem>
				<DropdownMenuItem onClick={onUpdate}>
					<ArrowDownToLine className="mr-2 h-4 w-4" />
					Update
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={onRemove} className="text-destructive focus:text-destructive">
					<Trash2 className="mr-2 h-4 w-4" />
					Remove
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
