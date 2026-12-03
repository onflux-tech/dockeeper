import { useState } from "react";
import { useParams, Link, useNavigate } from "react-router";
import {
	ArrowLeft,
	TerminalSquare,
	Play,
	Square,
	RotateCcw,
	Pause,
	CirclePlay,
	Trash2,
	ArrowDownToLine,
	MoreHorizontal,
	ArrowUpCircle,
	AlertTriangle,
	History,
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
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
	CascadeDeleteDialog,
	type ContainerCascadeOptions,
} from "@/components/cascade-delete-dialog";
import { useRecord } from "@/hooks/use-record";
import { useServers } from "@/hooks/use-servers";
import { useRealtime } from "@/hooks/use-realtime";
import { useHasCapability } from "@/hooks/use-permissions";
import { useContainerMetrics, type ContainerMetricRange } from "@/hooks/use-container-metrics";
import { useContainerActions } from "@/hooks/use-container-actions";
import { useRemoveContainerWithCascade } from "@/hooks/use-container-actions";
import { useDesiredState } from "@/hooks/use-desired-state";
import { QueryState } from "@/components/ui/query-state";
import { ContainerInfo } from "@/components/container/container-info";
import { ContainerMetrics } from "@/components/container/container-metrics";
import { LogViewer } from "@/components/container/log-viewer";
import { ResourceEditor } from "@/components/container/resource-editor";
import { EnvEditor } from "@/components/container/env-editor";
import { UpdateHistoryDialog } from "@/components/server/image-updates-dialogs";
import { TagSelector } from "@/components/tag-selector";

const statusVariantMap: Record<string, "default" | "secondary" | "destructive"> = {
	running: "default",
	paused: "secondary",
	exited: "destructive",
	dead: "destructive",
};

export default function ContainerDetailPage() {
	const { id } = useParams();
	const navigate = useNavigate();
	const canManageContainers = useHasCapability("containers.manage");
	const [metricRange, setMetricRange] = useState<ContainerMetricRange>("1h");

	const { data: container, isLoading, isError, refetch } = useRecord("containers", id);
	const { data: servers } = useServers();
	const server = servers?.find((item) => item.id === container?.server);
	const { data: metricsData, isLoading: loadingMetrics } = useContainerMetrics(id, metricRange);

	useRealtime("containers");
	useRealtime("container_metrics_raw");

	const actions = useContainerActions();
	const removeCascade = useRemoveContainerWithCascade();
	const desiredState = useDesiredState();
	const [removeOpen, setRemoveOpen] = useState(false);
	const [updateOpen, setUpdateOpen] = useState(false);
	const [historyOpen, setHistoryOpen] = useState(false);

	const metrics = metricsData ?? [];
	const statusVariant = statusVariantMap[container?.status ?? ""] ?? "secondary";

	const isRunning = container?.status === "running";
	const isPaused = container?.status === "paused";
	const isStopped = container?.status === "exited" || container?.status === "created";

	return (
		<div className="flex flex-col gap-6">
			{/* Header */}
			<div className="flex flex-wrap items-center gap-3">
				<Button variant="ghost" size="icon" className="h-8 w-8" asChild>
					<Link to="/containers">
						<ArrowLeft className="h-4 w-4" />
					</Link>
				</Button>
				{isLoading ? (
					<>
						<Skeleton className="h-7 w-48" />
						<Skeleton className="h-5 w-16 rounded-full" />
					</>
				) : (
					<>
						<h1 className="text-2xl font-semibold">{container?.name || "Container"}</h1>
						{container && <Badge variant={statusVariant}>{container.status}</Badge>}
						{container?.update_available && (
							<Badge variant="outline" className="gap-1 border-warning text-warning">
								<ArrowUpCircle className="h-3 w-3" />
								Update Available
							</Badge>
						)}

						{id && container && (
							<TagSelector resourceType="container" resourceId={id} resourceName={container.name} />
						)}

						{/* Desired State Drift Warning */}
						{container?.desired_state &&
							container.desired_state !== "none" &&
							((container.desired_state === "running" && container.status !== "running") ||
								(container.desired_state === "stopped" && container.status === "running")) && (
								<Badge variant="outline" className="gap-1 border-warning text-warning">
									<AlertTriangle className="h-3 w-3" />
									State Drift
								</Badge>
							)}

						{id && container && (
							<div className="ml-auto flex flex-wrap items-center gap-2">
								{canManageContainers && (
									<>
										<Select
											value={container.desired_state || "none"}
											onValueChange={(val) => desiredState.mutate({ id: id!, desiredState: val })}
										>
											<SelectTrigger className="h-8 w-auto min-w-[144px] whitespace-nowrap text-xs">
												<SelectValue placeholder="Desired" />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="none">No enforcement</SelectItem>
												<SelectItem value="running">Should run</SelectItem>
												<SelectItem value="stopped">Should stop</SelectItem>
											</SelectContent>
										</Select>
										{isStopped && (
											<Button variant="outline" size="sm" onClick={() => actions.start.mutate(id)}>
												<Play className="mr-1.5 h-4 w-4" />
												Start
											</Button>
										)}
										{isRunning && (
											<Button variant="outline" size="sm" onClick={() => actions.stop.mutate(id)}>
												<Square className="mr-1.5 h-4 w-4" />
												Stop
											</Button>
										)}
										<Button variant="outline" size="sm" onClick={() => actions.restart.mutate(id)}>
											<RotateCcw className="mr-1.5 h-4 w-4" />
											Restart
										</Button>
									</>
								)}

								<DropdownMenu>
									<DropdownMenuTrigger asChild>
										<Button variant="outline" size="icon" className="h-8 w-8" aria-label="Actions">
											<MoreHorizontal className="h-4 w-4" />
										</Button>
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end">
										{canManageContainers && isRunning && (
											<DropdownMenuItem onClick={() => actions.pause.mutate(id)}>
												<Pause className="mr-2 h-4 w-4" />
												Pause
											</DropdownMenuItem>
										)}
										{canManageContainers && isPaused && (
											<DropdownMenuItem onClick={() => actions.unpause.mutate(id)}>
												<CirclePlay className="mr-2 h-4 w-4" />
												Unpause
											</DropdownMenuItem>
										)}
										{canManageContainers && (
											<DropdownMenuItem onClick={() => setUpdateOpen(true)}>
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

								{canManageContainers && isRunning && (
									<Button variant="outline" size="sm" asChild>
										<Link to={`/containers/${id}/terminal`}>
											<TerminalSquare className="mr-1.5 h-4 w-4" />
											Terminal
										</Link>
									</Button>
								)}
							</div>
						)}
					</>
				)}
			</div>

			{!isLoading && (isError || !container) ? (
				<QueryState
					variant="error"
					title="Couldn't load container"
					description="This container wasn't found or the manager didn't answer."
					onRetry={() => void refetch()}
					framed
				/>
			) : (
				<Tabs defaultValue="info">
					<TabsList>
						<TabsTrigger value="info">Info</TabsTrigger>
						<TabsTrigger value="metrics">Metrics</TabsTrigger>
						<TabsTrigger value="resources">Resources</TabsTrigger>
						<TabsTrigger value="env">Environment</TabsTrigger>
						<TabsTrigger value="logs">Logs</TabsTrigger>
					</TabsList>

					<TabsContent value="info" className="mt-4">
						<ContainerInfo container={container} isLoading={isLoading} />
					</TabsContent>

					<TabsContent value="metrics" className="mt-4">
						<ContainerMetrics
							data={metrics}
							isLoading={loadingMetrics}
							range={metricRange}
							onRangeChange={setMetricRange}
						/>
					</TabsContent>

					<TabsContent value="resources" className="mt-4">
						<ResourceEditor
							container={container}
							isLoading={isLoading}
							readOnly={!canManageContainers}
						/>
					</TabsContent>

					<TabsContent value="env" className="mt-4">
						<EnvEditor
							container={container}
							isLoading={isLoading}
							readOnly={!canManageContainers}
						/>
					</TabsContent>

					<TabsContent value="logs" className="mt-4">
						{id && <LogViewer containerId={id} containerName={container?.name} />}
					</TabsContent>
				</Tabs>
			)}

			{/* Remove confirmation */}
			{id && (
				<CascadeDeleteDialog
					open={removeOpen}
					onOpenChange={setRemoveOpen}
					entityType="container"
					entityId={id}
					entityName={container?.name ?? "Container"}
					serverName={server?.name}
					onConfirm={(cascadeOptions: ContainerCascadeOptions) => {
						removeCascade.mutate(
							{ containerId: id, cascadeOptions },
							{ onSuccess: () => navigate("/containers") },
						);
						setRemoveOpen(false);
					}}
				/>
			)}

			{/* Update confirmation */}
			<AlertDialog open={updateOpen} onOpenChange={setUpdateOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Update container?</AlertDialogTitle>
						<AlertDialogDescription>
							This will pull the latest version of the image &quot;{container?.image}&quot; and
							recreate the container. The container will be briefly unavailable during the update.
							All configuration (ports, volumes, env vars, networks) will be preserved.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								if (id) actions.update.mutate(id);
								setUpdateOpen(false);
							}}
						>
							Update
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{id && container && (
				<UpdateHistoryDialog
					open={historyOpen}
					onOpenChange={setHistoryOpen}
					containerId={id}
					containerName={container.name}
					containerImage={container.image}
				/>
			)}
		</div>
	);
}
