import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
	ArrowDownToLine,
	ArrowUpCircle,
	Braces,
	ChartColumn,
	ChevronDown,
	ChevronUp,
	CirclePlay,
	Container,
	ExternalLink,
	Gauge,
	History,
	Info,
	MoreHorizontal,
	Pause,
	Play,
	RotateCw,
	ScrollText,
	Square,
	SquareTerminal,
	Trash2,
	Unplug,
	X,
} from "lucide-react";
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
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QueryState } from "@/components/ui/query-state";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
	CascadeDeleteDialog,
	type ContainerCascadeOptions,
} from "@/components/cascade-delete-dialog";
import { UpdateHistoryDialog } from "@/components/server/image-updates-dialogs";
import { TagSelector } from "@/components/tag-selector";
import { SessionList, type TerminalSession } from "@/components/terminal/session-list";
import { TerminalView } from "@/components/terminal/terminal-view";
import { useContainerActions, useRemoveContainerWithCascade } from "@/hooks/use-container-actions";
import { useContainerMetrics, type ContainerMetricRange } from "@/hooks/use-container-metrics";
import { useDesiredState } from "@/hooks/use-desired-state";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRecord } from "@/hooks/use-record";
import { formatUptimeFromDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ContainerRecord } from "@/types/pocketbase";
import { ContainerInfo } from "./container-info";
import { ContainerMetrics } from "./container-metrics";
import { EnvEditor } from "./env-editor";
import { LogViewer } from "./log-viewer";
import { ResourceEditor } from "./resource-editor";

export type ContainerSheetTab = "logs" | "terminal" | "info" | "metrics" | "env" | "resources";

interface ContainerSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	containers: ContainerRecord[];
	selectedContainer: ContainerRecord | null;
	onSelectContainer: (container: ContainerRecord) => void;
	serverNameMap?: Map<string, string>;
	serverOnlineMap?: Map<string, boolean>;
	onTagClick?: (tagName: string) => void;
}

function getStackName(container: ContainerRecord | undefined): string | null {
	if (!container?.labels || typeof container.labels !== "object") return null;
	const project = (container.labels as Record<string, unknown>)["com.docker.compose.project"];
	return typeof project === "string" && project ? project : null;
}

export function ContainerSheet({
	open,
	onOpenChange,
	containers,
	selectedContainer,
	onSelectContainer,
	serverNameMap,
	serverOnlineMap,
	onTagClick,
}: ContainerSheetProps) {
	const [activeTab, setActiveTab] = useState<ContainerSheetTab>("logs");
	const [metricRange, setMetricRange] = useState<ContainerMetricRange>("1h");
	const [removeOpen, setRemoveOpen] = useState(false);
	const [updateOpen, setUpdateOpen] = useState(false);
	const [historyOpen, setHistoryOpen] = useState(false);

	const canManageContainers = useHasCapability("containers.manage");
	const actions = useContainerActions();
	const removeCascade = useRemoveContainerWithCascade();
	const desiredState = useDesiredState();

	const currentIndex = selectedContainer
		? containers.findIndex((c) => c.id === selectedContainer.id)
		: -1;
	const isRemoved = !!selectedContainer && currentIndex === -1 && open;
	const listContainer = currentIndex >= 0 ? containers[currentIndex] : selectedContainer;
	const targetId = listContainer?.id;

	const recordQuery = useRecord("containers", open && !isRemoved ? targetId : undefined);
	const activeContainer = recordQuery.data ?? listContainer ?? undefined;
	const metricsQuery = useContainerMetrics(
		open && !isRemoved ? activeContainer?.id : undefined,
		metricRange,
	);

	const serverOnline = activeContainer
		? (serverOnlineMap?.get(activeContainer.server) ?? true)
		: true;
	const serverName = activeContainer
		? (serverNameMap?.get(activeContainer.server) ?? activeContainer.server)
		: "";

	const isRunning = activeContainer?.status === "running";
	const isPaused = activeContainer?.status === "paused";
	const isStopped = activeContainer?.status === "exited" || activeContainer?.status === "created";
	const stackName = getStackName(activeContainer);

	const stepPrev = useCallback(() => {
		if (currentIndex > 0) {
			onSelectContainer(containers[currentIndex - 1]);
		}
	}, [containers, currentIndex, onSelectContainer]);

	const stepNext = useCallback(() => {
		if (currentIndex >= 0 && currentIndex < containers.length - 1) {
			onSelectContainer(containers[currentIndex + 1]);
		} else if (isRemoved && containers.length > 0) {
			onSelectContainer(containers[0]);
		}
	}, [containers, currentIndex, isRemoved, onSelectContainer]);

	useEffect(() => {
		if (!open) return;
		function onKeyDown(e: KeyboardEvent) {
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
			if ((e.target as HTMLElement | null)?.closest(".xterm")) return;
			if (e.key === "ArrowUp") {
				e.preventDefault();
				stepPrev();
			} else if (e.key === "ArrowDown") {
				e.preventDefault();
				stepNext();
			}
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [open, stepPrev, stepNext]);

	const tabs: Array<{ key: ContainerSheetTab; label: string; icon: React.ReactNode }> = [
		{ key: "logs", label: "Logs", icon: <ScrollText className="h-3.5 w-3.5" /> },
		...(canManageContainers
			? [
					{
						key: "terminal" as const,
						label: "Terminal",
						icon: <SquareTerminal className="h-3.5 w-3.5" />,
					},
				]
			: []),
		{ key: "info", label: "Info", icon: <Info className="h-3.5 w-3.5" /> },
		{ key: "metrics", label: "Metrics", icon: <ChartColumn className="h-3.5 w-3.5" /> },
		{ key: "env", label: "Environment", icon: <Braces className="h-3.5 w-3.5" /> },
		{ key: "resources", label: "Resources", icon: <Gauge className="h-3.5 w-3.5" /> },
	];

	const actionsDisabled = !canManageContainers || !serverOnline || isRemoved;

	return (
		<>
			<Sheet open={open} onOpenChange={onOpenChange}>
				<SheetContent
					showCloseButton={false}
					className="flex w-full flex-col gap-0 p-0 sm:max-w-[720px]"
				>
					<SheetTitle className="sr-only">{activeContainer?.name ?? "Container"}</SheetTitle>
					<SheetDescription className="sr-only">Container inspector sheet</SheetDescription>

					<div className="flex items-center justify-between border-b px-4 py-2.5 text-xs text-muted-foreground">
						<div className="flex items-center gap-2">
							<span>
								{currentIndex >= 0
									? `${currentIndex + 1} of ${containers.length}`
									: `0 of ${containers.length}`}
							</span>
							<div className="flex items-center gap-0.5">
								<Button
									variant="ghost"
									size="icon"
									className="h-6 w-6"
									onClick={stepPrev}
									disabled={currentIndex <= 0}
									aria-label="Previous container"
								>
									<ChevronUp className="h-3.5 w-3.5" />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									className="h-6 w-6"
									onClick={stepNext}
									disabled={currentIndex < 0 || currentIndex >= containers.length - 1}
									aria-label="Next container"
								>
									<ChevronDown className="h-3.5 w-3.5" />
								</Button>
							</div>
							<span className="hidden sm:inline">↑ ↓ steps through the list</span>
						</div>

						<div className="flex items-center gap-2">
							{activeContainer && (
								<Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" asChild>
									<Link to={`/containers/${activeContainer.id}`}>
										Open full page
										<ExternalLink className="h-3 w-3" />
									</Link>
								</Button>
							)}
							<Button
								variant="ghost"
								size="icon"
								className="h-7 w-7"
								onClick={() => onOpenChange(false)}
								aria-label="Close sheet"
							>
								<X className="h-4 w-4" />
							</Button>
						</div>
					</div>

					{activeContainer && (
						<div className="flex flex-col gap-3 border-b px-4 py-3.5">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<div className="flex min-w-0 items-start gap-2.5">
									<div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-muted/40">
										<Container className="h-4 w-4 text-muted-foreground" />
									</div>
									<div className="min-w-0">
										<div className="flex flex-wrap items-center gap-2">
											<h2 className="truncate text-base font-semibold">{activeContainer.name}</h2>
											<Badge
												variant={
													isRemoved
														? "destructive"
														: !serverOnline
															? "secondary"
															: isRunning
																? "default"
																: "secondary"
												}
											>
												{isRemoved
													? "Removed"
													: !serverOnline
														? `Last seen ${activeContainer.status}`
														: activeContainer.status}
											</Badge>
											{activeContainer.update_available && (
												<Badge variant="outline" className="gap-1 border-warning text-warning">
													<ArrowUpCircle className="h-3 w-3" />
													Update Available
												</Badge>
											)}
										</div>
										<p className="mt-0.5 truncate text-xs text-muted-foreground">
											{activeContainer.image}
											{stackName ? ` · stack ${stackName}` : ""}
											{isRunning && activeContainer.started_at
												? ` · up ${formatUptimeFromDate(activeContainer.started_at)}`
												: ""}
										</p>
									</div>
								</div>

								<div className="flex flex-wrap items-center gap-1.5">
									{canManageContainers && (
										<Select
											value={activeContainer.desired_state || "none"}
											disabled={actionsDisabled}
											onValueChange={(val) =>
												desiredState.mutate({ id: activeContainer.id, desiredState: val })
											}
										>
											<SelectTrigger className="h-8 w-32 text-xs">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="none">No enforcement</SelectItem>
												<SelectItem value="running">Should run</SelectItem>
												<SelectItem value="stopped">Should stop</SelectItem>
											</SelectContent>
										</Select>
									)}
									{isStopped && (
										<Button
											variant="outline"
											size="sm"
											className="h-8"
											disabled={actionsDisabled}
											onClick={() => actions.start.mutate(activeContainer.id)}
										>
											<Play className="mr-1.5 h-3.5 w-3.5" />
											Start
										</Button>
									)}
									{isRunning && (
										<Button
											variant="outline"
											size="sm"
											className="h-8"
											disabled={actionsDisabled}
											onClick={() => actions.stop.mutate(activeContainer.id)}
										>
											<Square className="mr-1.5 h-3.5 w-3.5" />
											Stop
										</Button>
									)}
									<Button
										variant="outline"
										size="sm"
										className="h-8"
										disabled={actionsDisabled}
										onClick={() => actions.restart.mutate(activeContainer.id)}
									>
										<RotateCw className="mr-1.5 h-3.5 w-3.5" />
										Restart
									</Button>
									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<Button
												variant="outline"
												size="icon"
												className="h-8 w-8"
												aria-label="More actions"
											>
												<MoreHorizontal className="h-4 w-4" />
											</Button>
										</DropdownMenuTrigger>
										<DropdownMenuContent align="end">
											{isRunning && canManageContainers && (
												<DropdownMenuItem
													disabled={actionsDisabled}
													onClick={() => actions.pause.mutate(activeContainer.id)}
												>
													<Pause className="mr-2 h-4 w-4" />
													Pause
												</DropdownMenuItem>
											)}
											{isPaused && canManageContainers && (
												<DropdownMenuItem
													disabled={actionsDisabled}
													onClick={() => actions.unpause.mutate(activeContainer.id)}
												>
													<CirclePlay className="mr-2 h-4 w-4" />
													Unpause
												</DropdownMenuItem>
											)}
											{canManageContainers && (
												<DropdownMenuItem
													disabled={actionsDisabled}
													onClick={() => setUpdateOpen(true)}
												>
													<ArrowDownToLine className="mr-2 h-4 w-4" />
													Update
												</DropdownMenuItem>
											)}
											<DropdownMenuItem onClick={() => setHistoryOpen(true)}>
												<History className="mr-2 h-4 w-4" />
												View update history
											</DropdownMenuItem>
											{canManageContainers && (
												<>
													<DropdownMenuSeparator />
													<DropdownMenuItem
														disabled={actionsDisabled}
														onClick={() => setRemoveOpen(true)}
														className="text-destructive focus:text-destructive"
													>
														<Trash2 className="mr-2 h-4 w-4" />
														Remove
													</DropdownMenuItem>
												</>
											)}
										</DropdownMenuContent>
									</DropdownMenu>
								</div>
							</div>

							<TagSelector
								resourceType="container"
								resourceId={activeContainer.id}
								resourceName={activeContainer.name}
								onTagClick={onTagClick}
							/>

							{!serverOnline && !isRemoved && (
								<div className="flex items-center gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
									<Unplug className="h-3.5 w-3.5 shrink-0" />
									<span>
										{serverName} went offline · showing the last known state. Restart, Stop, Logs
										and Terminal need the agent and stay off until it reconnects.
									</span>
								</div>
							)}
						</div>
					)}

					<div className="flex items-center gap-1 overflow-x-auto border-b px-4 py-1.5">
						{tabs.map((tab) => (
							<button
								key={tab.key}
								type="button"
								onClick={() => setActiveTab(tab.key)}
								className={cn(
									"inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
									activeTab === tab.key
										? "bg-secondary text-foreground"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{tab.icon}
								{tab.label}
							</button>
						))}
					</div>

					<div className="min-h-0 flex-1 overflow-y-auto p-4">
						{isRemoved && selectedContainer ? (
							<QueryState
								variant="empty"
								title={`${selectedContainer.name} was removed`}
								description="It was removed while this sheet was open. Nothing here can be changed anymore."
								action={
									containers.length > 0 ? (
										<Button size="sm" variant="secondary" onClick={stepNext}>
											Next container
										</Button>
									) : undefined
								}
								framed
							/>
						) : recordQuery.isError && !recordQuery.data ? (
							<QueryState
								variant="error"
								title={`Couldn't load ${selectedContainer?.name ?? "container"}`}
								description="The manager didn't answer, so the details can't be shown."
								onRetry={() => void recordQuery.refetch()}
								action={
									<Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
										Close
									</Button>
								}
								framed
							/>
						) : activeContainer ? (
							<div key={activeContainer.id}>
								{activeTab === "logs" &&
									(!serverOnline ? (
										<QueryState
											variant="empty"
											title="Logs unavailable while offline"
											description={`${serverName} is offline. Logs reconnect automatically when the agent is back.`}
											framed
										/>
									) : (
										<LogViewer
											containerId={activeContainer.id}
											containerName={activeContainer.name}
										/>
									))}
								{activeTab === "terminal" &&
									(!serverOnline ? (
										<QueryState
											variant="empty"
											title="Terminal unavailable while offline"
											description={`${serverName} is offline. Terminal sessions require a live agent connection.`}
											framed
										/>
									) : (
										<ContainerTerminalPanel
											key={activeContainer.id}
											containerId={activeContainer.id}
											containerName={activeContainer.name}
										/>
									))}
								{activeTab === "info" && (
									<ContainerInfo
										container={activeContainer}
										isLoading={recordQuery.isLoading && !listContainer}
									/>
								)}
								{activeTab === "metrics" && (
									<ContainerMetrics
										data={metricsQuery.data ?? []}
										isLoading={metricsQuery.isLoading}
										range={metricRange}
										onRangeChange={setMetricRange}
									/>
								)}
								{activeTab === "env" && (
									<EnvEditor
										container={activeContainer}
										isLoading={recordQuery.isLoading && !listContainer}
										readOnly={actionsDisabled}
									/>
								)}
								{activeTab === "resources" && (
									<ResourceEditor
										container={activeContainer}
										isLoading={recordQuery.isLoading && !listContainer}
										readOnly={actionsDisabled}
									/>
								)}
							</div>
						) : null}
					</div>
				</SheetContent>
			</Sheet>

			{activeContainer && (
				<>
					<CascadeDeleteDialog
						open={removeOpen}
						onOpenChange={setRemoveOpen}
						entityType="container"
						entityId={activeContainer.id}
						entityName={activeContainer.name}
						serverName={serverName}
						onConfirm={(cascadeOptions: ContainerCascadeOptions) => {
							removeCascade.mutate({ containerId: activeContainer.id, cascadeOptions });
							setRemoveOpen(false);
							onOpenChange(false);
						}}
					/>

					<AlertDialog open={updateOpen} onOpenChange={setUpdateOpen}>
						<AlertDialogContent>
							<AlertDialogHeader>
								<AlertDialogTitle>Update container?</AlertDialogTitle>
								<AlertDialogDescription>
									This will pull the latest version of &quot;{activeContainer.image}&quot; and
									recreate {activeContainer.name}.
								</AlertDialogDescription>
							</AlertDialogHeader>
							<AlertDialogFooter>
								<AlertDialogCancel>Cancel</AlertDialogCancel>
								<AlertDialogAction
									onClick={() => {
										actions.update.mutate(activeContainer.id);
										setUpdateOpen(false);
									}}
								>
									Update
								</AlertDialogAction>
							</AlertDialogFooter>
						</AlertDialogContent>
					</AlertDialog>

					<UpdateHistoryDialog
						open={historyOpen}
						onOpenChange={setHistoryOpen}
						containerId={activeContainer.id}
						containerName={activeContainer.name}
						containerImage={activeContainer.image}
						serverName={serverName}
					/>
				</>
			)}
		</>
	);
}

function ContainerTerminalPanel({
	containerId,
	containerName,
}: {
	containerId: string;
	containerName: string;
}) {
	const nextSessionIdRef = useRef(2);
	const [sessions, setSessions] = useState<TerminalSession[]>([
		{ id: "1", label: "Session 1", cmd: "/bin/sh" },
	]);
	const [activeSessionId, setActiveSessionId] = useState("1");

	const addSession = useCallback((cmd?: string) => {
		const num = nextSessionIdRef.current++;
		const newSession: TerminalSession = {
			id: String(num),
			label: `Session ${num}`,
			cmd: cmd ?? "/bin/sh",
		};
		setSessions((prev) => [...prev, newSession]);
		setActiveSessionId(newSession.id);
	}, []);

	const closeSession = useCallback(
		(sessionId: string) => {
			setSessions((prev) => {
				const next = prev.filter((s) => s.id !== sessionId);
				if (next.length === 0) return prev;
				if (activeSessionId === sessionId) {
					setActiveSessionId(next[next.length - 1].id);
				}
				return next;
			});
		},
		[activeSessionId],
	);

	return (
		<div className="flex h-[460px] flex-col overflow-hidden rounded-md border">
			<SessionList
				sessions={sessions}
				activeId={activeSessionId}
				onSelect={setActiveSessionId}
				onAdd={addSession}
				onClose={closeSession}
			/>
			<div className="min-h-0 flex-1">
				{sessions.map((s) => (
					<TerminalView
						key={s.id}
						containerId={containerId}
						cmd={s.cmd}
						active={s.id === activeSessionId}
						footerNote={`${sessions.length} ${sessions.length === 1 ? "session" : "sessions"} on ${containerName} · they end when the sheet closes`}
					/>
				))}
			</div>
		</div>
	);
}
