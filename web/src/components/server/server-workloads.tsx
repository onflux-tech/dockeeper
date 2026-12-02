import {
	ArrowRight,
	Cog,
	Container,
	RotateCw,
	ScrollText,
	SquareTerminal,
	TriangleAlert,
} from "lucide-react";
import { Link } from "react-router";
import { HostActionsMenu } from "@/components/server/host-actions-menu";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useHostAction } from "@/hooks/use-host-actions";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ContainerRecord, HostAppRecord, ServerRecord } from "@/types/pocketbase";

interface ServerWorkloadsProps {
	server: ServerRecord;
	containers: ContainerRecord[];
	hostApps: HostAppRecord[];
	pending: boolean;
	error: boolean;
	partialError?: string;
	canViewContainers: boolean;
	canManageContainers: boolean;
	canManageApps: boolean;
	onViewAllContainers: () => void;
	onRetry: () => void;
}

type WorkloadRow =
	| {
			kind: "container";
			id: string;
			name: string;
			sub: string;
			typeLabel: string;
			status: string;
			cpu: number;
			mem: number;
			container: ContainerRecord;
	  }
	| {
			kind: "app";
			id: string;
			name: string;
			sub: string;
			typeLabel: string;
			status: string;
			cpu: number;
			mem: number;
			app: HostAppRecord;
	  };

function statusDotClass(status: string): string {
	if (status === "running" || status === "restarting") return "bg-primary";
	if (status === "dead" || status === "failed") return "bg-destructive";
	return "bg-subtle";
}

export function ServerWorkloads({
	server,
	containers,
	hostApps,
	pending,
	error,
	partialError,
	canViewContainers,
	canManageContainers,
	canManageApps,
	onViewAllContainers,
	onRetry,
}: ServerWorkloadsProps) {
	const hostAction = useHostAction();
	const isOffline = server.status === "offline";

	const rows: WorkloadRow[] = [
		...containers.map((container) => ({
			kind: "container" as const,
			id: `ctr-${container.id}`,
			name: container.name,
			sub: [container.image, container.compose_service].filter(Boolean).join(" · "),
			typeLabel: "Container",
			status: container.status,
			cpu: container.current_cpu || 0,
			mem: container.current_ram || 0,
			container,
		})),
		...hostApps.map((app) => ({
			kind: "app" as const,
			id: `app-${app.id}`,
			name: app.name,
			sub: [app.source, app.exec_path || (app.ports?.length ? `port ${app.ports[0]}` : "")]
				.filter(Boolean)
				.join(" · "),
			typeLabel: app.source,
			status: app.status,
			cpu: app.cpu_percent || 0,
			mem: app.mem_bytes || 0,
			app,
		})),
	]
		.sort((a, b) => b.cpu - a.cpu)
		.slice(0, 6);

	return (
		<section className="flex w-full flex-col overflow-hidden rounded-[10px] border border-border bg-card">
			<div className="flex h-[48px] flex-wrap items-center gap-2 px-4">
				<h2 className="text-[15px] leading-[normal] font-semibold">Top workloads</h2>
				<span className="text-[12px] leading-[normal] text-subtle">
					by CPU · containers and host apps
				</span>
				<span className="flex-1" />
				{canViewContainers ? (
					<button
						type="button"
						onClick={onViewAllContainers}
						className="inline-flex items-center gap-1 text-[12px] leading-[normal] font-medium text-muted-foreground hover:text-foreground"
					>
						All containers
						<ArrowRight className="size-[13px]" aria-hidden />
					</button>
				) : null}
			</div>

			{partialError ? (
				<div className="flex items-center gap-2 border-t border-warning/20 bg-warning/[0.08] px-4 py-2 text-[12px] text-foreground">
					<TriangleAlert className="size-[13px] shrink-0 text-warning" aria-hidden />
					<span className="flex-1">{partialError}</span>
					<button
						type="button"
						onClick={onRetry}
						className="text-[12px] font-medium text-foreground hover:text-primary"
					>
						Retry
					</button>
				</div>
			) : null}

			{pending ? (
				<div className="border-t border-border p-4">
					<QueryState variant="loading" title="Loading workloads" caption={false}>
						<div className="flex flex-col gap-2.5">
							{Array.from({ length: 4 }).map((_, index) => (
								<div key={index} className="flex items-center gap-3">
									<Skeleton className="size-4" />
									<Skeleton className="h-3.5 flex-1" />
									<Skeleton className="h-3.5 w-16" />
									<Skeleton className="h-3.5 w-12" />
								</div>
							))}
						</div>
					</QueryState>
				</div>
			) : error ? (
				<div className="border-t border-border p-6">
					<QueryState
						variant="error"
						title="Couldn't load workloads"
						description="Containers and host applications didn't answer."
						onRetry={onRetry}
					/>
				</div>
			) : rows.length === 0 ? (
				<div className="border-t border-border p-6">
					<QueryState
						variant="empty"
						title="No active workloads"
						description="Containers and host applications on this server appear here ranked by CPU."
					/>
				</div>
			) : (
				<div className="w-full overflow-x-auto">
					<table className="w-full min-w-[540px] border-collapse">
						<thead>
							<tr className="h-[32px] border-t border-border bg-background text-left text-[12px] leading-[normal] font-medium text-subtle">
								<th className="px-4 font-medium">Name</th>
								<th className="w-[88px] px-2 font-medium">Type</th>
								<th className="w-[88px] px-2 font-medium">Status</th>
								<th className="w-[64px] whitespace-nowrap px-2 font-medium">CPU</th>
								<th className="w-[88px] whitespace-nowrap px-2 font-medium">Memory</th>
								<th className="w-[68px] pr-4 text-right font-medium" />
							</tr>
						</thead>
						<tbody>
							{rows.map((row) => (
								<tr
									key={row.id}
									className="group/row h-[46px] border-t border-border transition-colors hover:bg-secondary"
								>
									<td className="px-4">
										<div className="flex min-w-0 items-center gap-2.5">
											{row.kind === "container" ? (
												<Container
													className="size-[15px] shrink-0 text-muted-foreground"
													aria-hidden
												/>
											) : (
												<Cog className="size-[15px] shrink-0 text-muted-foreground" aria-hidden />
											)}
											<div className="flex min-w-0 flex-col gap-[1px]">
												{row.kind === "container" ? (
													<Link
														to={`/containers/${row.container.id}`}
														className="truncate text-[13px] leading-[normal] font-medium text-foreground hover:text-primary"
													>
														{row.name}
													</Link>
												) : (
													<span className="truncate text-[13px] leading-[normal] font-medium text-foreground">
														{row.name}
													</span>
												)}
												<span
													className="line-clamp-1 font-mono break-all text-[11px] leading-[normal] text-subtle"
													title={row.sub}
												>
													{row.sub}
												</span>
											</div>
										</div>
									</td>
									<td className="px-2 text-[12px] leading-[normal] text-muted-foreground">
										{row.typeLabel}
									</td>
									<td className="px-2">
										<span className="inline-flex items-center gap-1.5 text-[12px] leading-[normal] text-muted-foreground">
											<span className={cn("size-1.5 rounded-full", statusDotClass(row.status))} />
											{row.status}
										</span>
									</td>
									<td className="whitespace-nowrap px-2 font-mono text-[12px] leading-[normal] text-muted-foreground">
										{row.cpu.toFixed(1)}%
									</td>
									<td className="whitespace-nowrap px-2 font-mono text-[12px] leading-[normal] text-muted-foreground">
										{formatBytes(row.mem)}
									</td>
									<td className="pr-3">
										<div className="flex items-center justify-end gap-1">
											{row.kind === "container" ? (
												<>
													<Button
														variant="ghost"
														size="icon-xs"
														aria-label={`View logs for ${row.name}`}
														asChild
													>
														<Link to={`/containers/${row.container.id}`}>
															<ScrollText className="size-[15px] text-subtle transition-colors group-hover/row:text-foreground" />
														</Link>
													</Button>
													{isOffline || !canManageContainers ? (
														<Tooltip>
															<TooltipTrigger asChild>
																<span className="inline-flex">
																	<Button
																		variant="ghost"
																		size="icon-xs"
																		disabled
																		aria-label={`Open terminal for ${row.name}`}
																	>
																		<SquareTerminal className="size-[15px] text-subtle" />
																	</Button>
																</span>
															</TooltipTrigger>
															<TooltipContent>
																{isOffline ? "Server is offline" : "Missing containers.manage"}
															</TooltipContent>
														</Tooltip>
													) : (
														<Button
															variant="ghost"
															size="icon-xs"
															aria-label={`Open terminal for ${row.name}`}
															asChild
														>
															<Link to={`/containers/${row.container.id}/terminal`}>
																<SquareTerminal className="size-[15px] text-subtle transition-colors group-hover/row:text-foreground" />
															</Link>
														</Button>
													)}
												</>
											) : (
												<>
													{isOffline ||
													!canManageApps ||
													(row.app.source !== "systemd" && row.app.source !== "pm2") ? (
														<Tooltip>
															<TooltipTrigger asChild>
																<span className="inline-flex">
																	<Button
																		variant="ghost"
																		size="icon-xs"
																		disabled
																		aria-label={`Restart ${row.name}`}
																	>
																		<RotateCw className="size-[15px] text-subtle" />
																	</Button>
																</span>
															</TooltipTrigger>
															<TooltipContent>
																{isOffline
																	? "Server is offline"
																	: !canManageApps
																		? "Missing host.apps.manage"
																		: "Actions available for systemd and PM2 apps"}
															</TooltipContent>
														</Tooltip>
													) : (
														<Button
															variant="ghost"
															size="icon-xs"
															aria-label={`Restart ${row.name}`}
															disabled={hostAction.isPending}
															onClick={() =>
																hostAction.mutate({
																	serverID: server.id,
																	source: row.app.source,
																	name: row.app.name,
																	action: "restart",
																})
															}
														>
															<RotateCw className="size-[15px] text-subtle transition-colors group-hover/row:text-foreground" />
														</Button>
													)}
													<HostActionsMenu
														serverID={server.id}
														app={row.app}
														serverOnline={!isOffline}
														size="icon-xs"
														iconClassName="text-subtle transition-colors group-hover/row:text-foreground"
													/>
												</>
											)}
										</div>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</section>
	);
}
