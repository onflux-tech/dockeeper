import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
	Archive,
	CheckCircle2,
	CirclePause,
	CircleX,
	Cog,
	Hexagon,
	Info,
	Lock,
	Play,
	Plus,
	RotateCw,
	Search,
	Square,
	Terminal,
} from "lucide-react";
import { PolicyDialog } from "@/components/backups/policy-dialog";
import { HealthCheckDialog } from "@/components/health-checks/health-check-dialog";
import { HostActionsMenu } from "@/components/server/host-actions-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useHostAction } from "@/hooks/use-host-actions";
import { useHasCapability } from "@/hooks/use-permissions";
import {
	appSourceSubtitle,
	formatAppPorts,
	formatBackupScheduleShort,
	matchAppBackupPolicies,
	matchAppHealthChecks,
} from "@/lib/apps";
import { formatBytes, formatUptime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
	BackupPolicyRecord,
	HealthCheckRecord,
	HostAppRecord,
	VolumeRecord,
} from "@/types/pocketbase";

interface HostAppsTableProps {
	apps: HostAppRecord[];
	isLoading: boolean;
	serverID?: string;
	serverOnline?: boolean;
	limit?: number;
	title?: string;
	subtitle?: string;
	action?: ReactNode;
	healthChecks?: HealthCheckRecord[];
	backupPolicies?: BackupPolicyRecord[];
	volumes?: VolumeRecord[];
	onSelectApp?: (app: HostAppRecord, filteredApps: HostAppRecord[]) => void;
}

type SourceFilter = "all" | "systemd" | "pm2" | "process";
type StatusFilter = "all" | "running" | "stopped" | "failed";

function SourceIcon({ source }: { source: HostAppRecord["source"] }) {
	if (source === "pm2") return <Hexagon className="h-4 w-4 text-muted-foreground" />;
	if (source === "systemd") return <Cog className="h-4 w-4 text-muted-foreground" />;
	return <Terminal className="h-4 w-4 text-muted-foreground" />;
}

function StatusCell({ app }: { app: HostAppRecord }) {
	const uptime = app.uptime_seconds > 0 ? formatUptime(app.uptime_seconds) : "";
	if (app.status === "running") {
		return (
			<span className="inline-flex items-center gap-1.5 text-xs text-primary">
				<CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
				<span className="font-mono">{uptime ? `running · ${uptime}` : "running"}</span>
			</span>
		);
	}
	if (app.status === "failed") {
		return (
			<span className="inline-flex items-center gap-1.5 text-xs text-destructive">
				<CircleX className="h-3.5 w-3.5 shrink-0" />
				<span className="font-mono">failed</span>
			</span>
		);
	}
	return (
		<span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
			<CirclePause className="h-3.5 w-3.5 shrink-0" />
			<span className="font-mono">{app.status}</span>
		</span>
	);
}

export function HostAppsTable({
	apps,
	isLoading,
	serverID,
	serverOnline = false,
	limit,
	title,
	subtitle,
	action,
	healthChecks = [],
	backupPolicies = [],
	volumes = [],
	onSelectApp,
}: HostAppsTableProps) {
	const [search, setSearch] = useState("");
	const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
	const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
	const [healthDialogApp, setHealthDialogApp] = useState<HostAppRecord | null>(null);
	const [policyDialogApp, setPolicyDialogApp] = useState<HostAppRecord | null>(null);
	const searchRef = useRef<HTMLInputElement>(null);

	const canManageApps = useHasCapability("host.apps.manage");
	const canManageHealth = useHasCapability("health.manage");
	const canManageBackups = useHasCapability("backups.manage");
	const actionMut = useHostAction();

	const showToolbar = !limit;

	useEffect(() => {
		if (!showToolbar) return;
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "/") return;
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
			e.preventDefault();
			searchRef.current?.focus();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [showToolbar]);

	const counts = useMemo(() => {
		const bySource = { all: apps.length, systemd: 0, pm2: 0, process: 0 };
		const byStatus = { all: apps.length, running: 0, stopped: 0, failed: 0 };
		for (const app of apps) {
			if (app.source === "systemd") bySource.systemd++;
			else if (app.source === "pm2") bySource.pm2++;
			else bySource.process++;

			if (app.status === "running") byStatus.running++;
			else if (app.status === "stopped") byStatus.stopped++;
			else if (app.status === "failed") byStatus.failed++;
		}
		return { bySource, byStatus };
	}, [apps]);

	const filteredApps = useMemo(() => {
		const q = search.trim().toLowerCase();
		return apps.filter((app) => {
			if (sourceFilter !== "all" && app.source !== sourceFilter) return false;
			if (statusFilter !== "all" && app.status !== statusFilter) return false;
			if (!q) return true;
			return (
				app.name.toLowerCase().includes(q) ||
				app.unit.toLowerCase().includes(q) ||
				app.pm_id.toLowerCase().includes(q) ||
				app.cwd.toLowerCase().includes(q)
			);
		});
	}, [apps, search, sourceFilter, statusFilter]);

	const visibleApps = limit ? filteredApps.slice(0, limit) : filteredApps;

	if (isLoading) {
		return (
			<div className="rounded-[10px] border border-border bg-card">
				<Table>
					<TableHeader>
						<TableRow>
							{Array.from({ length: 8 }).map((_, index) => (
								<TableHead key={index}>
									<Skeleton className="h-4 w-16" />
								</TableHead>
							))}
						</TableRow>
					</TableHeader>
					<TableBody>
						{Array.from({ length: 5 }).map((_, row) => (
							<TableRow key={row}>
								{Array.from({ length: 8 }).map((_, col) => (
									<TableCell key={col}>
										<Skeleton className="h-4 w-full" />
									</TableCell>
								))}
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		);
	}

	const summaryParts = [
		`${filteredApps.length} ${filteredApps.length === 1 ? "app" : "apps"}`,
		`${counts.byStatus.running} running`,
		`${counts.byStatus.stopped} stopped`,
	];
	if (counts.byStatus.failed > 0) {
		summaryParts.push(`${counts.byStatus.failed} failed`);
	}

	return (
		<div className="flex flex-col gap-3">
			{showToolbar ? (
				<div className="flex flex-wrap items-center gap-2.5">
					<div className="relative w-full sm:w-64">
						<Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
						<Input
							ref={searchRef}
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							placeholder="Filter by name or unit"
							className="h-8 pl-8 pr-8 text-xs"
						/>
						<kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-border bg-card px-1.5 py-px font-mono text-[10px] text-muted-foreground">
							/
						</kbd>
					</div>

					<div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
						{(
							[
								{ key: "all", label: "All", count: counts.bySource.all },
								{ key: "systemd", label: "systemd", count: counts.bySource.systemd },
								{ key: "pm2", label: "PM2", count: counts.bySource.pm2 },
								{ key: "process", label: "process", count: counts.bySource.process },
							] as const
						).map((seg) => (
							<button
								key={seg.key}
								type="button"
								onClick={() => setSourceFilter(seg.key)}
								className={cn(
									"inline-flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-xs",
									sourceFilter === seg.key
										? "bg-card font-medium text-foreground"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								<span>{seg.label}</span>
								<span className="font-mono text-[11px] text-muted-foreground">{seg.count}</span>
							</button>
						))}
					</div>

					<div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
						{(
							[
								{ key: "all", label: "Any status" },
								{ key: "running", label: "Running", count: counts.byStatus.running },
								{ key: "stopped", label: "Stopped", count: counts.byStatus.stopped },
								{ key: "failed", label: "Failed", count: counts.byStatus.failed },
							] as { key: StatusFilter; label: string; count?: number }[]
						).map((seg) => (
							<button
								key={seg.key}
								type="button"
								onClick={() => setStatusFilter(seg.key)}
								className={cn(
									"inline-flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-xs",
									statusFilter === seg.key
										? "bg-card font-medium text-foreground"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								<span>{seg.label}</span>
								{seg.count !== undefined ? (
									<span className="font-mono text-[11px] text-muted-foreground">{seg.count}</span>
								) : null}
							</button>
						))}
					</div>

					<span className="ml-auto text-xs text-muted-foreground">{summaryParts.join(" · ")}</span>
				</div>
			) : null}

			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				{title ? (
					<div className="flex items-start justify-between gap-3 border-b border-border p-4">
						<div>
							<h2 className="text-base font-semibold">{title}</h2>
							{subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
						</div>
						{action}
					</div>
				) : null}

				<div className="overflow-x-auto">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>App</TableHead>
								<TableHead className="w-36">Status</TableHead>
								<TableHead className="hidden w-28 md:table-cell">Ports</TableHead>
								<TableHead className="hidden w-20 lg:table-cell">CPU</TableHead>
								<TableHead className="hidden w-24 lg:table-cell">Memory</TableHead>
								<TableHead className="hidden w-20 xl:table-cell">Restarts</TableHead>
								<TableHead className="hidden w-36 xl:table-cell">Health</TableHead>
								<TableHead className="hidden w-32 2xl:table-cell">Backup</TableHead>
								<TableHead className="w-28 text-right" />
							</TableRow>
						</TableHeader>
						<TableBody>
							{visibleApps.length === 0 ? (
								<TableRow>
									<TableCell colSpan={9} className="py-8 text-center text-sm text-muted-foreground">
										{search || sourceFilter !== "all" || statusFilter !== "all"
											? "No applications match your filters."
											: "No applications reported."}
									</TableCell>
								</TableRow>
							) : (
								visibleApps.map((app) => {
									const ports = formatAppPorts(app.ports, 1);
									const appCheck = matchAppHealthChecks(healthChecks, app)[0];
									const appPolicy = matchAppBackupPolicies(backupPolicies, app)[0];
									const isReadOnly = app.source === "process";
									const canQuickAct = canManageApps && serverOnline && !isReadOnly;

									return (
										<TableRow
											key={app.id}
											className={onSelectApp ? "cursor-pointer hover:bg-secondary/40" : undefined}
											onClick={() => onSelectApp?.(app, filteredApps)}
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
											<TableCell>
												<StatusCell app={app} />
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
											<TableCell
												className="hidden text-xs xl:table-cell"
												onClick={(e) => {
													if (!appCheck && canManageHealth && serverOnline) {
														e.stopPropagation();
													}
												}}
											>
												{appCheck ? (
													<span
														className={cn(
															"inline-flex items-center gap-1.5 font-mono",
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
												) : canManageHealth && serverOnline ? (
													<button
														type="button"
														className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
														onClick={(e) => {
															e.stopPropagation();
															setHealthDialogApp(app);
														}}
													>
														<Plus className="h-3 w-3" />
														Add check
													</button>
												) : (
													<span className="text-muted-foreground">—</span>
												)}
											</TableCell>
											<TableCell
												className="hidden text-xs 2xl:table-cell"
												onClick={(e) => {
													if (!appPolicy && canManageBackups && serverOnline) {
														e.stopPropagation();
													}
												}}
											>
												{appPolicy ? (
													<span className="inline-flex items-center gap-1.5 font-mono text-primary">
														<Archive className="h-3 w-3" />
														{formatBackupScheduleShort(appPolicy.schedule)}
													</span>
												) : canManageBackups && serverOnline ? (
													<button
														type="button"
														className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
														onClick={(e) => {
															e.stopPropagation();
															setPolicyDialogApp(app);
														}}
													>
														<Plus className="h-3 w-3" />
														Add recipe
													</button>
												) : (
													<span className="text-muted-foreground">—</span>
												)}
											</TableCell>
											<TableCell onClick={(e) => e.stopPropagation()}>
												<div className="flex items-center justify-end gap-1">
													{isReadOnly ? (
														<Badge
															variant="outline"
															className="gap-1 font-mono text-[11px] text-muted-foreground"
														>
															<Lock className="h-3 w-3" />
															read-only
														</Badge>
													) : canQuickAct ? (
														app.status === "running" ? (
															<>
																<Button
																	type="button"
																	variant="outline"
																	size="icon"
																	className="h-7 w-7"
																	aria-label={`Restart ${app.name}`}
																	disabled={actionMut.isPending}
																	onClick={() =>
																		actionMut.mutate({
																			serverID: serverID ?? app.server,
																			source: app.source,
																			name: app.name,
																			action: "restart",
																		})
																	}
																>
																	<RotateCw className="h-3.5 w-3.5" />
																</Button>
																<Button
																	type="button"
																	variant="outline"
																	size="icon"
																	className="h-7 w-7"
																	aria-label={`Stop ${app.name}`}
																	disabled={actionMut.isPending}
																	onClick={() =>
																		actionMut.mutate({
																			serverID: serverID ?? app.server,
																			source: app.source,
																			name: app.name,
																			action: "stop",
																		})
																	}
																>
																	<Square className="h-3.5 w-3.5" />
																</Button>
															</>
														) : (
															<Button
																type="button"
																variant="outline"
																size="icon"
																className="h-7 w-7"
																aria-label={`Start ${app.name}`}
																disabled={actionMut.isPending}
																onClick={() =>
																	actionMut.mutate({
																		serverID: serverID ?? app.server,
																		source: app.source,
																		name: app.name,
																		action: "start",
																	})
																}
															>
																<Play className="h-3.5 w-3.5" />
															</Button>
														)
													) : null}
													{serverID ? (
														<HostActionsMenu
															serverID={serverID}
															app={app}
															serverOnline={serverOnline}
															size="icon-xs"
														/>
													) : null}
												</div>
											</TableCell>
										</TableRow>
									);
								})
							)}
						</TableBody>
					</Table>
				</div>
				{limit && filteredApps.length > limit ? (
					<div className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
						Showing {visibleApps.length} of {filteredApps.length}
					</div>
				) : null}
			</div>

			{showToolbar ? (
				<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
					<Info className="h-3.5 w-3.5 shrink-0" />
					<span>
						Start, stop and restart run through the agent for systemd and PM2 apps. Apps found only
						by an open port are read-only.
					</span>
				</p>
			) : null}

			{healthDialogApp ? (
				<HealthCheckDialog
					key={`table-health-${healthDialogApp.id}`}
					open
					onOpenChange={(next) => {
						if (!next) setHealthDialogApp(null);
					}}
					serverID={healthDialogApp.server}
					initialTargetType="host_app"
					initialAppSource={healthDialogApp.source}
					initialAppName={healthDialogApp.name}
					initialPort={healthDialogApp.ports?.[0]}
					initialName={`${healthDialogApp.name} check`}
				/>
			) : null}

			{policyDialogApp ? (
				<PolicyDialog
					key={`table-policy-${policyDialogApp.id}`}
					open
					onOpenChange={(next) => {
						if (!next) setPolicyDialogApp(null);
					}}
					serverID={policyDialogApp.server}
					volumes={volumes}
					hostApps={apps}
					initialTargetType="host_app"
					initialAppSource={policyDialogApp.source}
					initialAppName={policyDialogApp.name}
				/>
			) : null}
		</div>
	);
}
