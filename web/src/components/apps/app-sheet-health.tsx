import { useState } from "react";
import { Link } from "react-router";
import {
	ArrowUpRight,
	CheckCircle2,
	GitBranch,
	HeartPulse,
	Info,
	Pencil,
	Play,
	Plus,
	XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { useHealthCheckLogs, useTriggerHealthCheck } from "@/hooks/use-health-checks";
import { relativeTime } from "@/lib/format";
import { formatClock } from "@/lib/overview";
import { cn } from "@/lib/utils";
import type { HealthCheckRecord, HostAppRecord } from "@/types/pocketbase";

interface AppSheetHealthProps {
	app: HostAppRecord;
	checks: HealthCheckRecord[];
	serverOnline: boolean;
	canViewHealth: boolean;
	canManageHealth: boolean;
	onAddCheck: () => void;
	onEditCheck: (check: HealthCheckRecord) => void;
}

function HealthCheckCard({
	app,
	check,
	serverOnline,
	canManageHealth,
	onEdit,
}: {
	app: HostAppRecord;
	check: HealthCheckRecord;
	serverOnline: boolean;
	canManageHealth: boolean;
	onEdit: () => void;
}) {
	const [showAll, setShowAll] = useState(false);
	const triggerMut = useTriggerHealthCheck();
	const { data: logsData } = useHealthCheckLogs(check.id, 1, 30);

	const logs = logsData?.items ?? [];
	const totalLogs = logsData?.total_items ?? logs.length;
	const visibleLogs = showAll ? logs : logs.slice(0, 5);
	const stripLogs = logs.slice(0, 30).reverse();
	const latest = logs[0];
	const passedCount = logs.filter((l) => l.success).length;
	const avgResponse =
		logs.length > 0
			? Math.round(logs.reduce((s, l) => s + l.response_time_ms, 0) / logs.length)
			: 0;

	const disabledReason = !canManageHealth
		? "Missing health.manage"
		: !serverOnline
			? "Server is offline"
			: undefined;

	const targetLabel =
		check.check_type === "process"
			? `PROCESS ${app.name}`
			: `${check.check_type.toUpperCase()} ${check.check_type === "http" ? `${check.scheme || "http"}://` : ""}${check.host || "localhost"}:${check.port}${check.check_type === "http" ? check.url_path || "/" : ""}`;

	return (
		<div className="flex flex-col gap-3">
			<div className="rounded-[10px] border border-border bg-card p-3.5">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<HeartPulse className="h-4 w-4 text-muted-foreground" />
						<span className="text-sm font-semibold">{check.name}</span>
						<Badge
							variant={
								check.status === "healthy"
									? "default"
									: check.status === "unhealthy"
										? "destructive"
										: "secondary"
							}
						>
							{check.status}
						</Badge>
					</div>
					<div className="flex items-center gap-1.5">
						<TooltipProvider>
							<Tooltip>
								<TooltipTrigger asChild>
									<span className="inline-flex">
										<Button
											size="sm"
											variant="outline"
											className="h-7 text-xs"
											onClick={() => triggerMut.mutate(check.id)}
											disabled={!!disabledReason || triggerMut.isPending}
										>
											<Play className="mr-1 h-3.5 w-3.5" />
											Run now
										</Button>
									</span>
								</TooltipTrigger>
								{disabledReason ? <TooltipContent>{disabledReason}</TooltipContent> : null}
							</Tooltip>
						</TooltipProvider>
						<TooltipProvider>
							<Tooltip>
								<TooltipTrigger asChild>
									<span className="inline-flex">
										<Button
											size="sm"
											variant="ghost"
											className="h-7 text-xs"
											onClick={onEdit}
											disabled={!!disabledReason}
										>
											<Pencil className="mr-1 h-3.5 w-3.5" />
											Edit
										</Button>
									</span>
								</TooltipTrigger>
								{disabledReason ? <TooltipContent>{disabledReason}</TooltipContent> : null}
							</Tooltip>
						</TooltipProvider>
					</div>
				</div>

				<p className="mt-1.5 font-mono text-xs text-muted-foreground">
					{targetLabel}
					{check.check_type === "http" ? ` · expects ${check.expected_status}` : ""} · every{" "}
					{check.interval_seconds} s · timeout {check.timeout_seconds} s
				</p>

				<div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
					<div>
						<p className="text-[11px] text-muted-foreground">Last check</p>
						<p className="mt-0.5 font-mono text-sm font-semibold">
							{latest
								? `${latest.status_code > 0 ? `${latest.status_code} · ` : ""}${latest.response_time_ms} ms`
								: "—"}
						</p>
						<p className="text-[11px] text-muted-foreground">
							{check.last_check_at ? relativeTime(check.last_check_at) : "never"}
						</p>
					</div>
					<div>
						<p className="text-[11px] text-muted-foreground">Passed</p>
						<p className="mt-0.5 font-mono text-sm font-semibold">
							{logs.length > 0 ? `${passedCount} of ${logs.length}` : "—"}
						</p>
						<p className="text-[11px] text-muted-foreground">recent window</p>
					</div>
					<div>
						<p className="text-[11px] text-muted-foreground">Response</p>
						<p className="mt-0.5 font-mono text-sm font-semibold">
							{logs.length > 0 ? `${avgResponse} ms avg` : "—"}
						</p>
						<p className="text-[11px] text-muted-foreground">recent logs</p>
					</div>
					<div>
						<p className="text-[11px] text-muted-foreground">Next check</p>
						<p className="mt-0.5 font-mono text-sm font-semibold">
							{check.next_check_at ? relativeTime(check.next_check_at) : "—"}
						</p>
						<p className="text-[11px] text-muted-foreground">every {check.interval_seconds} s</p>
					</div>
				</div>

				<div className="mt-3 flex h-5 items-end gap-[3px]">
					{Array.from({ length: 30 }).map((_, idx) => {
						const entry = stripLogs[idx];
						return (
							<div
								key={idx}
								title={
									entry
										? `${formatClock(entry.checked_at)} · ${entry.success ? "passed" : "failed"} (${entry.response_time_ms} ms)`
										: undefined
								}
								className={cn(
									"h-full flex-1 rounded-[2px]",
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

				<div className="mt-2.5 flex items-start gap-2 text-xs text-muted-foreground">
					<GitBranch className="mt-0.5 h-3.5 w-3.5 shrink-0" />
					<span>
						Unhealthy after {check.failure_threshold} failures in a row, healthy again after{" "}
						{check.success_threshold} {check.success_threshold === 1 ? "success" : "successes"}. Each
						change raises Host App Degraded or Host App Recovered for alert rules.
					</span>
				</div>

				<div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs">
					<div className="flex items-center gap-2 text-muted-foreground">
						<Info className="h-3.5 w-3.5 shrink-0" />
						<span>
							Auto-restart is for containers.{" "}
							{app.source === "pm2"
								? `PM2 already restarts ${app.name} when it crashes.`
								: "Host apps are managed by systemd or the host."}
						</span>
					</div>
					<Link
						to="/alerts"
						className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
					>
						Alert me on failure
						<ArrowUpRight className="h-3.5 w-3.5" />
					</Link>
				</div>
			</div>

			<div className="space-y-2">
				<div className="flex items-center justify-between text-[11px] text-muted-foreground">
					<span className="font-medium uppercase tracking-wider">RECENT RESULTS</span>
					<span>from the check log</span>
				</div>
				<div className="overflow-hidden rounded-[10px] border border-border bg-card">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead className="w-24">Time</TableHead>
								<TableHead className="w-28">Result</TableHead>
								<TableHead className="w-20">Status</TableHead>
								<TableHead className="w-24">Response</TableHead>
								<TableHead>Error</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{visibleLogs.length === 0 ? (
								<TableRow>
									<TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">
										No check executions logged yet.
									</TableCell>
								</TableRow>
							) : (
								visibleLogs.map((log) => (
									<TableRow
										key={log.id}
										className={!log.success ? "bg-destructive/5" : undefined}
									>
										<TableCell className="font-mono text-xs text-muted-foreground">
											{formatClock(log.checked_at)}
										</TableCell>
										<TableCell className="text-xs">
											{log.success ? (
												<span className="inline-flex items-center gap-1 text-primary">
													<CheckCircle2 className="h-3.5 w-3.5" />
													passed
												</span>
											) : (
												<span className="inline-flex items-center gap-1 text-destructive">
													<XCircle className="h-3.5 w-3.5" />
													failed
												</span>
											)}
										</TableCell>
										<TableCell className="font-mono text-xs">
											{log.status_code > 0 ? log.status_code : "—"}
										</TableCell>
										<TableCell className="font-mono text-xs">
											{log.response_time_ms} ms
										</TableCell>
										<TableCell className="font-mono text-xs text-muted-foreground">
											{log.error || "—"}
										</TableCell>
									</TableRow>
								))
							)}
						</TableBody>
					</Table>
				</div>
				{totalLogs > 5 ? (
					<div className="flex items-center justify-between text-xs text-muted-foreground">
						<span>
							Showing {visibleLogs.length} of {totalLogs}
						</span>
						<button
							type="button"
							className="font-medium text-primary hover:underline"
							onClick={() => setShowAll((v) => !v)}
						>
							{showAll ? "Show less" : "Show all"}
						</button>
					</div>
				) : null}
			</div>
		</div>
	);
}

export function AppSheetHealth({
	app,
	checks,
	serverOnline,
	canViewHealth,
	canManageHealth,
	onAddCheck,
	onEditCheck,
}: AppSheetHealthProps) {
	if (!canViewHealth) {
		return (
			<div className="rounded-[10px] border border-border bg-card p-6 text-center text-sm text-muted-foreground">
				Missing health.view permission to view health checks.
			</div>
		);
	}

	const addDisabledReason = !canManageHealth
		? "Missing health.manage"
		: !serverOnline
			? "Server is offline"
			: undefined;

	return (
		<div className="flex flex-col gap-4">
			{checks.length === 0 ? (
				<div className="rounded-[10px] border border-dashed border-border bg-card p-6 text-center">
					<HeartPulse className="mx-auto h-6 w-6 text-muted-foreground" />
					<p className="mt-2 text-sm font-medium">No health check configured</p>
					<p className="mt-1 text-xs text-muted-foreground">
						Monitor HTTP, TCP or process availability for {app.name}.
					</p>
				</div>
			) : (
				checks.map((check) => (
					<HealthCheckCard
						key={check.id}
						app={app}
						check={check}
						serverOnline={serverOnline}
						canManageHealth={canManageHealth}
						onEdit={() => onEditCheck(check)}
					/>
				))
			)}

			<TooltipProvider>
				<Tooltip>
					<TooltipTrigger asChild>
						<span className="inline-flex w-full">
							<Button
								type="button"
								variant="outline"
								className="w-full"
								onClick={onAddCheck}
								disabled={!!addDisabledReason}
							>
								<Plus className="mr-1.5 h-4 w-4" />
								{checks.length === 0 ? "Add check" : "Add a TCP or process check"}
							</Button>
						</span>
					</TooltipTrigger>
					{addDisabledReason ? <TooltipContent>{addDisabledReason}</TooltipContent> : null}
				</Tooltip>
			</TooltipProvider>
		</div>
	);
}
