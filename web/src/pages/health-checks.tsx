import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
	HeartPulse,
	Plus,
	Trash2,
	Play,
	Pencil,
	CheckCircle2,
	XCircle,
	HelpCircle,
	ScrollText,
	ChevronLeft,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { HealthCheckDialog } from "@/components/health-checks/health-check-dialog";
import { useHasCapability } from "@/hooks/use-permissions";
import {
	useHealthChecks,
	useHealthCheckLogs,
	useDeleteHealthCheck,
	useTriggerHealthCheck,
} from "@/hooks/use-health-checks";
import type { HealthCheckRecord } from "@/types/pocketbase";
import { relativeTime } from "@/lib/format";

// ── Status helpers ────────────────────────────────────────

const statusConfig: Record<string, { icon: typeof CheckCircle2; color: string; label: string }> = {
	healthy: { icon: CheckCircle2, color: "text-success", label: "Healthy" },
	unhealthy: { icon: XCircle, color: "text-destructive", label: "Unhealthy" },
	unknown: { icon: HelpCircle, color: "text-muted-foreground", label: "Unknown" },
};

function StatusBadge({ status }: { status: string }) {
	const cfg = statusConfig[status] ?? statusConfig.unknown;
	const Icon = cfg.icon;
	return (
		<Badge variant="outline" className="gap-1">
			<Icon className={`h-3 w-3 ${cfg.color}`} />
			{cfg.label}
		</Badge>
	);
}

// ── Main page ─────────────────────────────────────────────

export default function HealthChecksPage() {
	const [searchParams] = useSearchParams();
	const serverFilter = searchParams.get("server");
	const { data: allChecks, isLoading } = useHealthChecks();
	const checks = useMemo(
		() => (serverFilter ? allChecks?.filter((check) => check.server === serverFilter) : allChecks),
		[allChecks, serverFilter],
	);
	const [showCreate, setShowCreate] = useState(false);
	const [logsFor, setLogsFor] = useState<HealthCheckRecord | null>(null);
	const [editCheck, setEditCheck] = useState<HealthCheckRecord | null>(null);
	const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
	const deleteMut = useDeleteHealthCheck();
	const triggerMut = useTriggerHealthCheck();
	const canManage = useHasCapability("health.manage");

	const healthy = checks?.filter((c) => c.status === "healthy").length ?? 0;
	const unhealthy = checks?.filter((c) => c.status === "unhealthy").length ?? 0;
	const total = checks?.length ?? 0;

	return (
		<div className="flex flex-col gap-6">
			<div className="flex items-center justify-between">
				<div className="flex items-center gap-2">
					<HeartPulse className="h-5 w-5 text-muted-foreground" />
					<h1 className="text-2xl font-semibold">Health Checks</h1>
				</div>
				{canManage && (
					<Button size="sm" onClick={() => setShowCreate(true)}>
						<Plus className="mr-1.5 h-4 w-4" />
						New Check
					</Button>
				)}
			</div>

			{/* Summary cards */}
			<div className="grid grid-cols-3 gap-4">
				<Card>
					<CardContent className="flex items-center gap-3 py-0">
						<HeartPulse className="h-5 w-5 text-muted-foreground" />
						<div>
							<p className="text-2xl font-bold">{total}</p>
							<p className="text-xs text-muted-foreground">Total Checks</p>
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="flex items-center gap-3 py-0">
						<CheckCircle2 className="h-5 w-5 text-success" />
						<div>
							<p className="text-2xl font-bold">{healthy}</p>
							<p className="text-xs text-muted-foreground">Healthy</p>
						</div>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="flex items-center gap-3 py-0">
						<XCircle className="h-5 w-5 text-destructive" />
						<div>
							<p className="text-2xl font-bold">{unhealthy}</p>
							<p className="text-xs text-muted-foreground">Unhealthy</p>
						</div>
					</CardContent>
				</Card>
			</div>

			{/* Checks list */}
			{isLoading ? (
				<div className="space-y-3">
					{[1, 2, 3].map((i) => (
						<Skeleton key={i} className="h-20 w-full" />
					))}
				</div>
			) : !checks || checks.length === 0 ? (
				<Card>
					<CardContent className="flex flex-col items-center justify-center py-12 text-center">
						<HeartPulse className="h-10 w-10 text-muted-foreground/50" />
						<p className="mt-2 text-sm text-muted-foreground">No health checks configured.</p>
						{canManage && (
							<Button
								variant="outline"
								size="sm"
								className="mt-4"
								onClick={() => setShowCreate(true)}
							>
								<Plus className="mr-1.5 h-4 w-4" />
								Create your first health check
							</Button>
						)}
					</CardContent>
				</Card>
			) : (
				<div className="space-y-3">
					{checks.map((check) => (
						<Card key={check.id}>
							<CardContent className="flex items-center justify-between gap-4 py-0">
								<div className="flex flex-col gap-1 min-w-0">
									<div className="flex flex-wrap items-center gap-2">
										<span className="font-medium truncate min-w-0">{check.name}</span>
										<StatusBadge status={check.status} />
										{!check.enabled && <Badge variant="secondary">Disabled</Badge>}
										{check.target_type === "host_app" && (
											<Badge variant="outline" className="text-[10px]">
												{check.app_source}/{check.app_name}
											</Badge>
										)}
									</div>
									<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
										<span>Port {check.port}</span>
										<span>{check.url_path || "/"}</span>
										<span>Every {check.interval_seconds}s</span>
										{check.auto_restart && check.target_type !== "host_app" && (
											<Badge variant="outline" className="text-[10px]">
												Auto-restart
											</Badge>
										)}
										{check.last_check_at && <span>Last: {relativeTime(check.last_check_at)}</span>}
									</div>
								</div>
								<div className="flex items-center gap-1 shrink-0">
									{canManage && (
										<Button
											variant="ghost"
											size="icon"
											className="h-8 w-8"
											title="Trigger now"
											onClick={() => triggerMut.mutate(check.id)}
											disabled={triggerMut.isPending}
										>
											<Play className="h-4 w-4" />
										</Button>
									)}
									<Button
										variant="ghost"
										size="icon"
										className="h-8 w-8"
										title="View logs"
										onClick={() => setLogsFor(check)}
									>
										<ScrollText className="h-4 w-4" />
									</Button>
									{canManage && (
										<Button
											variant="ghost"
											size="icon"
											className="h-8 w-8"
											title="Edit"
											onClick={() => setEditCheck(check)}
										>
											<Pencil className="h-4 w-4" />
										</Button>
									)}
									{canManage && (
										<Button
											variant="ghost"
											size="icon"
											className="h-8 w-8 text-destructive hover:text-destructive"
											title="Delete"
											onClick={() => setConfirmDeleteId(check.id)}
											disabled={deleteMut.isPending}
										>
											<Trash2 className="h-4 w-4" />
										</Button>
									)}
								</div>
							</CardContent>
						</Card>
					))}
				</div>
			)}

			{/* Create dialog */}
			<HealthCheckDialog open={showCreate} onOpenChange={setShowCreate} />

			{/* Edit dialog */}
			<HealthCheckDialog
				open={!!editCheck}
				onOpenChange={(open) => !open && setEditCheck(null)}
				check={editCheck ?? undefined}
			/>

			{/* Logs dialog */}
			<LogsDialog
				check={logsFor}
				open={!!logsFor}
				onOpenChange={(open) => !open && setLogsFor(null)}
			/>

			{/* Delete confirmation */}
			<AlertDialog
				open={!!confirmDeleteId}
				onOpenChange={(open) => !open && setConfirmDeleteId(null)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Delete Health Check</AlertDialogTitle>
						<AlertDialogDescription>
							Are you sure you want to delete this health check? This action cannot be undone.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								if (confirmDeleteId) {
									deleteMut.mutate(confirmDeleteId, {
										onSuccess: () => setConfirmDeleteId(null),
									});
								}
							}}
							variant="destructive"
						>
							Delete
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}

// ── Logs Dialog ───────────────────────────────────────────

function LogsDialog({
	check,
	open,
	onOpenChange,
}: {
	check: HealthCheckRecord | null;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const [page, setPage] = useState(1);
	const { data, isLoading } = useHealthCheckLogs(check?.id ?? "", page, 20);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle>Logs — {check?.name}</DialogTitle>
				</DialogHeader>

				{isLoading ? (
					<div className="space-y-2">
						{[1, 2, 3].map((i) => (
							<Skeleton key={i} className="h-10 w-full" />
						))}
					</div>
				) : !data?.items?.length ? (
					<p className="py-8 text-center text-sm text-muted-foreground">No logs yet.</p>
				) : (
					<div className="space-y-4">
						<div className="rounded-md border">
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Time</TableHead>
										<TableHead>Status</TableHead>
										<TableHead>Code</TableHead>
										<TableHead>Latency</TableHead>
										<TableHead>Error</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{data.items.map((log) => (
										<TableRow key={log.id}>
											<TableCell className="text-xs text-muted-foreground whitespace-nowrap">
												{new Date(log.checked_at).toLocaleString()}
											</TableCell>
											<TableCell>
												{log.success ? (
													<CheckCircle2 className="h-4 w-4 text-success" />
												) : (
													<XCircle className="h-4 w-4 text-destructive" />
												)}
											</TableCell>
											<TableCell className="font-mono text-xs">{log.status_code || "—"}</TableCell>
											<TableCell className="font-mono text-xs">{log.response_time_ms}ms</TableCell>
											<TableCell className="text-xs text-muted-foreground truncate max-w-[200px]">
												{log.error || "—"}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</div>

						{data.total_items > 20 && (
							<div className="flex items-center justify-between text-sm">
								<span className="text-muted-foreground">
									Page {page} ({data.total_items} total)
								</span>
								<div className="flex gap-2">
									<Button
										variant="outline"
										size="sm"
										disabled={page <= 1}
										onClick={() => setPage((p) => p - 1)}
									>
										<ChevronLeft className="h-4 w-4" />
									</Button>
									<Button
										variant="outline"
										size="sm"
										disabled={page * 20 >= data.total_items}
										onClick={() => setPage((p) => p + 1)}
									>
										Next
									</Button>
								</div>
							</div>
						)}
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
