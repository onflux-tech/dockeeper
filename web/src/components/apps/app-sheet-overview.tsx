import { useState } from "react";
import {
	Archive,
	Check,
	CheckCircle2,
	Copy,
	HeartPulse,
	Plus,
	RotateCw,
	XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useHealthCheckLogs } from "@/hooks/use-health-checks";
import { useHostAppMetrics } from "@/hooks/use-host-app-metrics";
import {
	bucketHostAppMetrics,
	formatAppPorts,
	formatBackupScheduleShort,
	totalRestartDeltas,
} from "@/lib/apps";
import { formatBytes, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	HealthCheckRecord,
	HostAppRecord,
} from "@/types/pocketbase";

interface AppSheetOverviewProps {
	app: HostAppRecord;
	serverOnline: boolean;
	healthCheck?: HealthCheckRecord;
	backupPolicy?: BackupPolicyRecord;
	backupRecords: BackupRecordRecord[];
	canManageHealth: boolean;
	canManageBackups: boolean;
	onOpenMetrics: () => void;
	onAddHealthCheck: () => void;
	onAddBackupPolicy: () => void;
	onEditBackupPolicy: () => void;
	onTriggerBackup: () => void;
	triggerBackupPending: boolean;
}

function MiniSparkline({
	title,
	valueLabel,
	buckets,
	amber,
}: {
	title: string;
	valueLabel: string;
	buckets: ReturnType<typeof bucketHostAppMetrics>["buckets"];
	amber?: boolean;
}) {
	return (
		<div className="rounded-lg border border-border bg-card p-3">
			<div className="mb-2 flex items-baseline justify-between gap-2">
				<span className="text-xs text-muted-foreground">{title}</span>
				<span
					className={cn(
						"font-mono text-xs font-semibold tabular-nums",
						amber ? "text-amber-400" : "text-foreground",
					)}
				>
					{valueLabel}
				</span>
			</div>
			<div className="flex h-9 items-end gap-[2px]">
				{buckets.map((b, idx) => (
					<div
						key={idx}
						className="flex h-full flex-1 items-end"
						title={b.hasData ? `${b.clock} · ${b.valueLabel}` : `${b.clock} · no sample`}
					>
						<div
							className={cn(
								"w-full rounded-[1.5px]",
								!b.hasData
									? "h-[2px] bg-secondary/40"
									: b.value <= 0
										? "h-[2px] bg-secondary"
										: amber
											? "bg-amber-400"
											: "bg-primary/80",
							)}
							style={
								b.hasData && b.value > 0
									? { height: `${Math.max(3, Math.round((b.height / 56) * 34))}px` }
									: undefined
							}
						/>
					</div>
				))}
			</div>
			<p className="mt-1.5 text-[11px] text-muted-foreground">last 24h</p>
		</div>
	);
}

export function AppSheetOverview({
	app,
	serverOnline,
	healthCheck,
	backupPolicy,
	backupRecords,
	canManageHealth,
	canManageBackups,
	onOpenMetrics,
	onAddHealthCheck,
	onAddBackupPolicy,
	onEditBackupPolicy,
	onTriggerBackup,
	triggerBackupPending,
}: AppSheetOverviewProps) {
	const [copied, setCopied] = useState(false);
	const metrics = useHostAppMetrics(app.server, app.source, app.name, "24h", true);
	const { data: logsData } = useHealthCheckLogs(healthCheck?.id ?? "", 1, 30);

	const ports = formatAppPorts(app.ports, 4);
	const cpuBuckets = bucketHostAppMetrics(metrics.points, "24h", "cpu").buckets;
	const memBuckets = bucketHostAppMetrics(metrics.points, "24h", "memory").buckets;
	const restartBuckets = bucketHostAppMetrics(metrics.points, "24h", "restarts").buckets;
	const restarts24h = metrics.points.length > 1 ? totalRestartDeltas(metrics.points) : app.restarts;
	const latestBackup = backupRecords[0];
	const logs = (logsData?.items ?? []).slice(0, 30).reverse();

	const handleCopyLog = () => {
		if (!app.log_path || !navigator.clipboard) return;
		void navigator.clipboard.writeText(app.log_path).then(() => {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		});
	};

	const sourceDisplay =
		app.source === "pm2"
			? `PM2 · id ${app.pm_id || "—"}`
			: app.source === "systemd"
				? `systemd · ${app.unit || app.name}`
				: "process";

	const healthDisabledReason = !canManageHealth
		? "Missing health.manage"
		: !serverOnline
			? "Server is offline"
			: undefined;

	const backupDisabledReason = !canManageBackups
		? "Missing backups.manage"
		: !serverOnline
			? "Server is offline"
			: undefined;

	return (
		<div className="flex flex-col gap-3">
			{app.restarts > 0 ? (
				<div className="flex items-center justify-between gap-3 rounded-[10px] border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5">
					<div className="flex items-start gap-2.5">
						<RotateCw className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
						<div className="text-xs">
							<p className="font-semibold text-amber-300">
								{app.restarts} {app.restarts === 1 ? "restart" : "restarts"} in the last 24 hours
							</p>
							<p className="text-muted-foreground">
								{app.source === "pm2"
									? "PM2 brought it back each time."
									: "Process restarted on the host."}
							</p>
						</div>
					</div>
					<Button
						variant="ghost"
						size="sm"
						className="h-7 shrink-0 text-xs"
						onClick={onOpenMetrics}
					>
						See metrics
					</Button>
				</div>
			) : null}

			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				<div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
					<div className="divide-y divide-border">
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">Source</p>
							<p className="mt-0.5 font-mono text-xs text-foreground">{sourceDisplay}</p>
						</div>
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">Exec</p>
							<p
								className="mt-0.5 truncate font-mono text-xs text-foreground"
								title={app.exec_path}
							>
								{app.exec_path || "—"}
							</p>
						</div>
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">PIDs</p>
							<p className="mt-0.5 font-mono text-xs text-foreground">
								{app.pids?.length ? app.pids.join(", ") : "—"}
							</p>
						</div>
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">Disk I/O</p>
							<p className="mt-0.5 font-mono text-xs text-foreground">
								read {formatBytes(app.disk_read_bytes)} · write {formatBytes(app.disk_write_bytes)}
							</p>
						</div>
					</div>
					<div className="divide-y divide-border">
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">Working dir</p>
							<p className="mt-0.5 truncate font-mono text-xs text-foreground" title={app.cwd}>
								{app.cwd || "—"}
							</p>
						</div>
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">User</p>
							<p className="mt-0.5 font-mono text-xs text-foreground">{app.user || "—"}</p>
						</div>
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">Ports</p>
							<p className="mt-0.5 font-mono text-xs text-foreground">
								{ports.all.length ? ports.all.join(", ") : "—"}
							</p>
						</div>
						<div className="px-3.5 py-2.5">
							<p className="text-[11px] text-muted-foreground">Last seen</p>
							<p className="mt-0.5 font-mono text-xs text-foreground">
								{app.last_seen ? relativeTime(app.last_seen) : "—"}
							</p>
						</div>
					</div>
				</div>
				<div className="flex items-center justify-between gap-2 border-t border-border px-3.5 py-2.5">
					<div className="min-w-0">
						<p className="text-[11px] text-muted-foreground">Log file</p>
						<p
							className="mt-0.5 truncate font-mono text-xs text-foreground"
							title={app.log_path || undefined}
						>
							{app.log_path || "—"}
						</p>
					</div>
					{app.log_path ? (
						<Button
							type="button"
							variant="outline"
							size="icon"
							className="h-7 w-7 shrink-0"
							onClick={handleCopyLog}
							aria-label="Copy log path"
						>
							{copied ? (
								<Check className="h-3.5 w-3.5 text-primary" />
							) : (
								<Copy className="h-3.5 w-3.5" />
							)}
						</Button>
					) : null}
				</div>
			</div>

			{metrics.isRestricted ? (
				<div className="rounded-lg border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
					App metrics history requires administrator access.
				</div>
			) : (
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
					<MiniSparkline
						title="CPU"
						valueLabel={`${app.cpu_percent.toFixed(1)}%`}
						buckets={cpuBuckets}
					/>
					<MiniSparkline
						title="Memory"
						valueLabel={app.mem_bytes > 0 ? formatBytes(app.mem_bytes, 0) : "—"}
						buckets={memBuckets}
					/>
					<MiniSparkline
						title="Restarts"
						valueLabel={`${restarts24h} today`}
						buckets={restartBuckets}
						amber={restarts24h > 0}
					/>
				</div>
			)}

			<div className="rounded-[10px] border border-border bg-card p-3.5">
				<div className="flex items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<HeartPulse className="h-4 w-4 text-muted-foreground" />
						<span className="text-sm font-semibold">Health check</span>
					</div>
					{healthCheck ? (
						<Badge
							variant={
								healthCheck.status === "healthy"
									? "default"
									: healthCheck.status === "unhealthy"
										? "destructive"
										: "secondary"
							}
						>
							{healthCheck.status}
						</Badge>
					) : (
						<TooltipProvider>
							<Tooltip>
								<TooltipTrigger asChild>
									<span className="inline-flex">
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs"
											onClick={onAddHealthCheck}
											disabled={!!healthDisabledReason}
										>
											<Plus className="mr-1 h-3.5 w-3.5" />
											Add check
										</Button>
									</span>
								</TooltipTrigger>
								{healthDisabledReason ? (
									<TooltipContent>{healthDisabledReason}</TooltipContent>
								) : null}
							</Tooltip>
						</TooltipProvider>
					)}
				</div>

				{healthCheck ? (
					<div className="mt-2.5 space-y-2">
						<p className="font-mono text-xs text-muted-foreground">
							{healthCheck.check_type.toUpperCase()}{" "}
							{healthCheck.check_type !== "process"
								? `${healthCheck.host || "localhost"}:${healthCheck.port}${healthCheck.url_path || ""}`
								: app.name}{" "}
							· every {healthCheck.interval_seconds}s
						</p>
						<div className="flex items-center gap-2">
							<span className="shrink-0 text-[11px] text-muted-foreground">last 30</span>
							<div className="flex flex-1 items-center gap-[2px]">
								{Array.from({ length: 30 }).map((_, idx) => {
									const entry = logs[idx];
									return (
										<span
											key={idx}
											className={cn(
												"h-2.5 flex-1 rounded-[2px]",
												!entry
													? "bg-secondary/40"
													: entry.success
														? "bg-primary/80"
														: "bg-destructive",
											)}
										/>
									);
								})}
							</div>
						</div>
						<p className="text-[11px] text-muted-foreground">
							Fails after {healthCheck.failure_threshold} checks in a row · raises Host App Degraded
							· auto-restart is for containers only
						</p>
					</div>
				) : (
					<p className="mt-2 text-xs text-muted-foreground">
						No health check configured for this app yet.
					</p>
				)}
			</div>

			<div className="rounded-[10px] border border-border bg-card p-3.5">
				<div className="flex items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<Archive className="h-4 w-4 text-muted-foreground" />
						<span className="text-sm font-semibold">Backup recipe</span>
					</div>
					{backupPolicy ? (
						<div className="flex items-center gap-1.5">
							<TooltipProvider>
								<Tooltip>
									<TooltipTrigger asChild>
										<span className="inline-flex">
											<Button
												size="sm"
												variant="ghost"
												className="h-7 text-xs"
												onClick={onEditBackupPolicy}
												disabled={!!backupDisabledReason}
											>
												Edit
											</Button>
										</span>
									</TooltipTrigger>
									{backupDisabledReason ? (
										<TooltipContent>{backupDisabledReason}</TooltipContent>
									) : null}
								</Tooltip>
							</TooltipProvider>
							<TooltipProvider>
								<Tooltip>
									<TooltipTrigger asChild>
										<span className="inline-flex">
											<Button
												size="sm"
												variant="outline"
												className="h-7 text-xs"
												onClick={onTriggerBackup}
												disabled={!!backupDisabledReason || triggerBackupPending}
											>
												<Archive className="mr-1 h-3.5 w-3.5" />
												Back up now
											</Button>
										</span>
									</TooltipTrigger>
									{backupDisabledReason ? (
										<TooltipContent>{backupDisabledReason}</TooltipContent>
									) : null}
								</Tooltip>
							</TooltipProvider>
						</div>
					) : (
						<TooltipProvider>
							<Tooltip>
								<TooltipTrigger asChild>
									<span className="inline-flex">
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs"
											onClick={onAddBackupPolicy}
											disabled={!!backupDisabledReason}
										>
											<Plus className="mr-1 h-3.5 w-3.5" />
											Add recipe
										</Button>
									</span>
								</TooltipTrigger>
								{backupDisabledReason ? (
									<TooltipContent>{backupDisabledReason}</TooltipContent>
								) : null}
							</Tooltip>
						</TooltipProvider>
					)}
				</div>

				{backupPolicy ? (
					<div className="mt-2.5 space-y-2 text-xs">
						<p className="font-mono text-muted-foreground">
							{backupPolicy.paths?.join(", ") || "—"}
							{backupPolicy.exclude?.length
								? ` · excludes ${backupPolicy.exclude.join(", ")}`
								: ""}{" "}
							· {formatBackupScheduleShort(backupPolicy.schedule)} · keeps{" "}
							{backupPolicy.retention_days} days · s3://{backupPolicy.s3_bucket}/
							{backupPolicy.s3_prefix}
						</p>
						{latestBackup ? (
							<div className="flex items-center gap-1.5 text-muted-foreground">
								{latestBackup.status === "success" ? (
									<CheckCircle2 className="h-3.5 w-3.5 text-primary" />
								) : (
									<XCircle className="h-3.5 w-3.5 text-destructive" />
								)}
								<span>
									Last run {latestBackup.status === "success" ? "succeeded" : latestBackup.status}{" "}
									{relativeTime(latestBackup.started_at)}
									{latestBackup.size > 0 ? ` · ${formatBytes(latestBackup.size)}` : ""}
								</span>
							</div>
						) : (
							<p className="text-muted-foreground">No backup runs recorded yet.</p>
						)}
					</div>
				) : (
					<p className="mt-2 text-xs text-muted-foreground">
						No backup recipe configured for this app yet.
					</p>
				)}
			</div>
		</div>
	);
}
