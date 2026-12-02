import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
	ArrowDownToLine,
	ArrowRight,
	ArrowUpRight,
	CheckCircle2,
	History,
	Loader2,
	RefreshCw,
	XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import {
	useApplyUpdate,
	useCheckUpdates,
	useUpdateHistory,
	type CheckResult,
} from "@/hooks/use-updates";
import { relativeTime } from "@/lib/format";
import type { ContainerRecord, ServerRecord } from "@/types/pocketbase";

interface ImageUpdatesDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	server: ServerRecord;
	containers: ContainerRecord[];
	canManageContainers: boolean;
}

type ApplyState = "pending" | "updating" | "updated" | "failed";

function shortDigest(digest?: string): string {
	if (!digest) return "—";
	const raw = digest.startsWith("sha256:") ? digest.slice(7) : digest;
	return raw.slice(0, 7);
}

function getStackLabel(container: ContainerRecord): string {
	const labels = container.labels as Record<string, unknown> | undefined;
	const project = labels?.["com.docker.compose.project"];
	return typeof project === "string" && project ? `stack ${project}` : "standalone";
}

function formatDuration(start?: string, end?: string): string {
	if (!start || !end) return "—";
	const diffMs = Math.max(0, new Date(end).getTime() - new Date(start).getTime());
	const sec = Math.round(diffMs / 1000);
	if (sec < 60) return `${sec} s`;
	const min = Math.floor(sec / 60);
	const rem = sec % 60;
	return `${min} m ${String(rem).padStart(2, "0")} s`;
}

export function ImageUpdatesDialog({
	open,
	onOpenChange,
	server,
	containers,
	canManageContainers,
}: ImageUpdatesDialogProps) {
	const checkUpdates = useCheckUpdates();
	const applyUpdate = useApplyUpdate();

	const updatable = containers.filter((c) => c.update_available);
	const [selected, setSelected] = useState<Set<string>>(() => new Set(updatable.map((c) => c.id)));
	const [checkResults, setCheckResults] = useState<CheckResult[] | null>(null);
	const [applyPhase, setApplyPhase] = useState<"review" | "applying" | "done">("review");
	const [applyStates, setApplyStates] = useState<
		Record<string, { state: ApplyState; error?: string }>
	>({});
	const [historyContainer, setHistoryContainer] = useState<ContainerRecord | null>(null);
	const prevOpenRef = useRef(false);
	const applyRunIdRef = useRef(0);

	useEffect(() => {
		if (open && !prevOpenRef.current) {
			applyRunIdRef.current += 1;
			setSelected(new Set(containers.filter((c) => c.update_available).map((c) => c.id)));
			setCheckResults(null);
			setApplyPhase("review");
			setApplyStates({});
		}
		if (!open) {
			applyRunIdRef.current += 1;
		}
		prevOpenRef.current = open;
	}, [open, containers]);

	const serverCheckResults = checkResults
		? checkResults.filter((r) => r.server_id === server.id)
		: null;
	const checkErrors = (serverCheckResults ?? []).filter((r) => !!r.error);
	const resultById = new Map((serverCheckResults ?? []).map((r) => [r.container_id, r]));

	const activeList = serverCheckResults
		? containers.filter((c) => resultById.get(c.id)?.update_available ?? c.update_available)
		: updatable;

	function toggleOne(id: string) {
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}

	async function handleCheckAgain() {
		try {
			const res = await checkUpdates.mutateAsync();
			setCheckResults(res.results);
			const nextSelected = res.results
				.filter((r) => r.server_id === server.id && r.update_available)
				.map((r) => r.container_id);
			setSelected(new Set(nextSelected));
			setApplyPhase("review");
		} catch {
			return;
		}
	}

	async function handleUpdateSelected() {
		const ids = activeList.filter((c) => selected.has(c.id)).map((c) => c.id);
		if (ids.length === 0) return;
		const runId = ++applyRunIdRef.current;
		setApplyPhase("applying");
		const initial: Record<string, { state: ApplyState; error?: string }> = {};
		for (const id of ids) initial[id] = { state: "pending" };
		setApplyStates(initial);

		for (const id of ids) {
			if (applyRunIdRef.current !== runId) return;
			setApplyStates((prev) => ({ ...prev, [id]: { state: "updating" } }));
			try {
				await applyUpdate.mutateAsync(id);
				if (applyRunIdRef.current !== runId) return;
				setApplyStates((prev) => ({ ...prev, [id]: { state: "updated" } }));
			} catch (err) {
				if (applyRunIdRef.current !== runId) return;
				setApplyStates((prev) => ({
					...prev,
					[id]: {
						state: "failed",
						error: err instanceof Error ? err.message : "Update failed",
					},
				}));
			}
		}
		if (applyRunIdRef.current === runId) {
			setApplyPhase("done");
		}
	}

	const selectedCount = activeList.filter((c) => selected.has(c.id)).length;
	const updatedCount = Object.values(applyStates).filter((s) => s.state === "updated").length;
	const totalApplyCount = Object.keys(applyStates).length;

	return (
		<>
			<Dialog open={open} onOpenChange={onOpenChange}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<ArrowDownToLine className="h-4 w-4 text-primary" />
							{checkUpdates.isPending
								? "Checking for image updates"
								: applyPhase === "applying"
									? `Updating ${totalApplyCount} containers`
									: applyPhase === "done"
										? `${updatedCount} of ${totalApplyCount} containers updated`
										: activeList.length === 0
											? `No updates on ${server.name}`
											: `Image updates on ${server.name}`}
						</DialogTitle>
						<DialogDescription>
							{checkUpdates.isPending
								? "Asking each registry for the latest digest"
								: `Each update pulls the same tag again, recreates the container with its config and rolls back if it isn't healthy within 60 s.`}
						</DialogDescription>
					</DialogHeader>

					{checkUpdates.isPending ? (
						<div className="space-y-2 py-4">
							<Skeleton className="h-10 w-full" />
							<Skeleton className="h-10 w-full" />
						</div>
					) : applyPhase !== "review" ? (
						<ScrollArea className="max-h-72">
							<div className="space-y-2">
								{Object.entries(applyStates).map(([cid, status]) => {
									const container = containers.find((c) => c.id === cid);
									return (
										<div
											key={cid}
											className="flex flex-col gap-1 rounded-md border px-3 py-2 text-xs"
										>
											<div className="flex items-center justify-between gap-2">
												<div className="flex items-center gap-2">
													{status.state === "updating" && (
														<Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
													)}
													{status.state === "updated" && (
														<CheckCircle2 className="h-3.5 w-3.5 text-success" />
													)}
													{status.state === "failed" && (
														<XCircle className="h-3.5 w-3.5 text-destructive" />
													)}
													<span className="font-medium">{container?.name ?? cid}</span>
												</div>
												<div className="flex items-center gap-2">
													<Badge
														variant={
															status.state === "updated"
																? "default"
																: status.state === "failed"
																	? "destructive"
																	: "secondary"
														}
													>
														{status.state}
													</Badge>
													{applyPhase === "done" && container && (
														<Button
															variant="ghost"
															size="sm"
															className="h-6 px-2 text-xs"
															onClick={() => setHistoryContainer(container)}
														>
															View history
														</Button>
													)}
												</div>
											</div>
											{status.error && <p className="text-destructive">{status.error}</p>}
										</div>
									);
								})}
							</div>
						</ScrollArea>
					) : (
						<div className="space-y-3">
							{activeList.length > 0 && (
								<ScrollArea className="max-h-64">
									<div className="space-y-2">
										{activeList.map((c) => {
											const check = resultById.get(c.id);
											return (
												<label
													key={c.id}
													className="flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs hover:bg-muted/40"
												>
													<div className="flex min-w-0 items-center gap-2.5">
														<Checkbox
															checked={selected.has(c.id)}
															onCheckedChange={() => toggleOne(c.id)}
														/>
														<div className="min-w-0">
															<div className="flex items-center gap-1.5 font-medium">
																<span className="truncate">{c.name}</span>
																<Badge variant="outline" className="text-[10px]">
																	{getStackLabel(c)}
																</Badge>
															</div>
															<div
																className="line-clamp-1 break-all text-muted-foreground"
																title={c.image}
															>
																{c.image}
															</div>
														</div>
													</div>
													<div className="flex shrink-0 items-center gap-1 font-mono text-[11px] text-muted-foreground">
														<span>{shortDigest(check?.current_digest)}</span>
														<ArrowRight className="h-3 w-3" />
														<span className="text-foreground">
															{shortDigest(check?.remote_digest ?? c.update_digest)}
														</span>
													</div>
												</label>
											);
										})}
									</div>
								</ScrollArea>
							)}

							{checkErrors.length > 0 && (
								<div className="space-y-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs">
									{checkErrors.map((err) => (
										<div key={err.container_id}>
											<p className="font-medium text-destructive">
												{err.container_name} couldn&apos;t be checked
											</p>
											<p className="text-muted-foreground">{err.error}</p>
										</div>
									))}
									<Button variant="outline" size="sm" className="h-7 text-xs" asChild>
										<Link to="/settings?tab=registries">
											Open Registries
											<ArrowUpRight className="ml-1 h-3 w-3" />
										</Link>
									</Button>
								</div>
							)}
						</div>
					)}

					<DialogFooter>
						{applyPhase === "review" ? (
							<>
								<Button
									variant="outline"
									size="sm"
									disabled={!canManageContainers || checkUpdates.isPending}
									onClick={() => void handleCheckAgain()}
								>
									<RefreshCw className="mr-1.5 h-3.5 w-3.5" />
									Check again
								</Button>
								{activeList.length > 0 && !checkUpdates.isPending && (
									<Button
										size="sm"
										disabled={!canManageContainers || selectedCount === 0}
										onClick={() => void handleUpdateSelected()}
									>
										Update {selectedCount}
									</Button>
								)}
							</>
						) : (
							<Button size="sm" onClick={() => onOpenChange(false)}>
								Done
							</Button>
						)}
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{historyContainer && (
				<UpdateHistoryDialog
					open={!!historyContainer}
					onOpenChange={(next) => {
						if (!next) setHistoryContainer(null);
					}}
					containerId={historyContainer.id}
					containerName={historyContainer.name}
					containerImage={historyContainer.image}
					serverName={server.name}
				/>
			)}
		</>
	);
}

interface UpdateHistoryDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	containerId: string;
	containerName: string;
	containerImage?: string;
	serverName?: string;
}

export function UpdateHistoryDialog({
	open,
	onOpenChange,
	containerId,
	containerName,
	containerImage,
	serverName,
}: UpdateHistoryDialogProps) {
	const historyQuery = useUpdateHistory(open ? containerId : undefined);
	const records = historyQuery.data ?? [];

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<History className="h-4 w-4 text-muted-foreground" />
						Update history · {containerName}
					</DialogTitle>
					<DialogDescription className={!(serverName || containerImage) ? "sr-only" : undefined}>
						{[serverName, containerImage].filter(Boolean).join(" · ") || "Container update history"}
					</DialogDescription>
				</DialogHeader>

				{historyQuery.isLoading ? (
					<div className="space-y-2 py-2">
						<Skeleton className="h-10 w-full" />
						<Skeleton className="h-10 w-full" />
					</div>
				) : historyQuery.isError ? (
					<div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
						<span>Couldn&apos;t load update history.</span>
						<Button size="sm" variant="secondary" onClick={() => void historyQuery.refetch()}>
							Retry
						</Button>
					</div>
				) : records.length === 0 ? (
					<p className="py-6 text-center text-sm text-muted-foreground">
						No update history recorded yet.
					</p>
				) : (
					<ScrollArea className="max-h-72">
						<div className="space-y-2">
							{records.map((rec) => (
								<div key={rec.id} className="rounded-md border px-3 py-2 text-xs">
									<div className="flex items-center justify-between gap-2">
										<span className="font-medium">
											{rec.started_at ? relativeTime(rec.started_at) : rec.created}
										</span>
										<Badge
											variant={
												rec.status === "success"
													? "default"
													: rec.status === "failed" || rec.status === "rolledback"
														? "destructive"
														: "secondary"
											}
										>
											{rec.status}
										</Badge>
									</div>
									<p className="mt-1 wrap-anywhere text-muted-foreground">
										took {formatDuration(rec.started_at, rec.completed_at)}
										{rec.error ? ` · ${rec.error}` : ""}
									</p>
								</div>
							))}
						</div>
					</ScrollArea>
				)}

				<DialogFooter>
					<Button size="sm" onClick={() => onOpenChange(false)}>
						Close
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
