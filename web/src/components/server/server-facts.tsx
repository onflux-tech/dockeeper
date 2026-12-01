import { useState } from "react";
import { EditServerDialog } from "@/components/server/edit-server-dialog";
import type { MetricPoint } from "@/hooks/use-server-metrics";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { HealthCheckRecord, ServerRecord } from "@/types/pocketbase";

interface ServerFactsProps {
	server: ServerRecord;
	latestMetric?: MetricPoint;
	healthChecks: HealthCheckRecord[];
	canManageServers: boolean;
}

const connectivityConfig = {
	healthy: { label: "connectivity ok", className: "bg-primary/12 text-primary" },
	degraded: { label: "degraded", className: "bg-destructive/15 text-destructive" },
	unknown: { label: "unknown", className: "bg-secondary text-muted-foreground" },
} as const;

function scopeLabel(server: ServerRecord): string {
	const scope = server.view_scope || "auto";
	if (scope === "docker") return "docker only";
	if (scope === "server") return "server apps only";
	if (scope === "both") return "host + docker";
	return server.orchestrator === "none" ? "host only" : "host + docker";
}

function certLabel(certExpiresAt: string): string {
	if (!certExpiresAt) return "—";
	const normalized = certExpiresAt.includes(" ") ? certExpiresAt.replace(" ", "T") : certExpiresAt;
	const target = new Date(normalized);
	if (Number.isNaN(target.getTime())) return "—";
	const days = Math.ceil((target.getTime() - Date.now()) / 86_400_000);
	if (days < 0) return "expired";
	return `expires in ${days} days`;
}

export function ServerFacts({
	server,
	latestMetric,
	healthChecks,
	canManageServers,
}: ServerFactsProps) {
	const [editOpen, setEditOpen] = useState(false);

	const connectivity =
		server.status === "offline"
			? { label: "offline", className: "bg-secondary text-muted-foreground" }
			: (connectivityConfig[server.connectivity_status] ?? connectivityConfig.unknown);
	const details = server.connectivity_details;

	const latencyParts = [
		details?.internet ? `net ${details.internet.ms}` : "",
		details?.dns ? `dns ${details.dns.ms}` : "",
		details?.gateway ? `gw ${details.gateway.ms}` : "",
	].filter(Boolean);
	const latency = latencyParts.length > 0 ? `${latencyParts.join(" · ")} ms` : "—";

	const httpChecks = healthChecks.filter((check) => check.check_type === "http");
	const healthyHttp = httpChecks.filter((check) => check.status === "healthy").length;
	const httpSummary =
		details?.http && details.http.total > 0
			? `${details.http.ok}/${details.http.total} OK · ${details.http.latency_ms} ms`
			: httpChecks.length > 0
				? `${healthyHttp}/${httpChecks.length} OK`
				: "—";

	const cpuSummary =
		[server.cpu_model, server.cpu_cores > 0 ? `${server.cpu_cores} cores` : ""]
			.filter(Boolean)
			.join(" · ") || "—";

	const memTotal = server.mem_total || latestMetric?.mem_total || 0;
	const swapTotal = latestMetric?.swap_total || 0;
	const memSummary =
		memTotal > 0
			? `${formatBytes(memTotal)}${swapTotal > 0 ? ` · swap ${formatBytes(swapTotal)}` : ""}`
			: "—";

	const rootPartition = latestMetric?.partitions?.find((part) => part.mountpoint === "/");
	const diskSummary =
		rootPartition && rootPartition.total > 0
			? `${formatBytes(rootPartition.used)} of ${formatBytes(rootPartition.total)}`
			: latestMetric && latestMetric.disk_total > 0
				? `${formatBytes(latestMetric.disk_used)} of ${formatBytes(latestMetric.disk_total)}`
				: server.current_disk > 0
					? `${server.current_disk.toFixed(1)}%`
					: "—";

	const rows = [
		{ label: "Latency", value: latency },
		{ label: "HTTP checks", value: httpSummary },
		{ label: "CPU", value: cpuSummary },
		{ label: "Memory", value: memSummary },
		{ label: "Disk /", value: diskSummary },
		{ label: "Agent cert", value: certLabel(server.cert_expires_at) },
		{ label: "View scope", value: scopeLabel(server) },
	];

	return (
		<>
			<section className="flex w-full flex-col overflow-hidden rounded-[10px] border border-border bg-card">
				<div className="flex h-[46px] items-center gap-2 px-4">
					<h2 className="text-[14px] leading-[normal] font-semibold">Server</h2>
					<span
						className={cn(
							"inline-flex h-5 items-center rounded-[10px] px-[7px] font-mono text-[11px] leading-[normal] font-semibold",
							connectivity.className,
						)}
					>
						{connectivity.label}
					</span>
					<span className="flex-1" />
					{canManageServers ? (
						<button
							type="button"
							onClick={() => setEditOpen(true)}
							className="text-[12px] leading-[normal] font-medium text-muted-foreground hover:text-foreground"
						>
							Edit
						</button>
					) : null}
				</div>

				{rows.map((row) => (
					<div
						key={row.label}
						className="flex min-h-[30px] items-center justify-between gap-3 border-t border-border px-4 py-[7px]"
					>
						<span className="shrink-0 text-[12px] leading-[normal] text-subtle">{row.label}</span>
						<span className="truncate font-mono text-[12px] leading-[normal] text-muted-foreground">
							{row.value}
						</span>
					</div>
				))}
			</section>

			{canManageServers ? (
				<EditServerDialog open={editOpen} onOpenChange={setEditOpen} server={server} />
			) : null}
		</>
	);
}
