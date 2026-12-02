import { BellPlus, CircleCheck, CircleHelp, CircleX, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { useHasCapability } from "@/hooks/use-permissions";
import {
	INTERNET_PROBE_TARGET,
	latestFailure,
	latestGatewayMethod,
	probeP95,
	probeSeries,
	probeSummaryLabel,
	probeValue,
	type ProbeName,
} from "@/lib/connectivity-history";
import { relativeTime } from "@/lib/format";
import { formatClock } from "@/lib/overview";
import { cn } from "@/lib/utils";
import type {
	HealthCheckRecord,
	ServerConnectivityRawRecord,
	ServerRecord,
} from "@/types/pocketbase";

interface ConnectivityStripProps {
	server: ServerRecord;
	samples: ServerConnectivityRawRecord[];
	checks: HealthCheckRecord[];
	checksKnown: boolean;
}

const STATES = {
	healthy: { label: "Connectivity healthy", icon: CircleCheck, tone: "text-primary" },
	degraded: { label: "Connectivity degraded", icon: TriangleAlert, tone: "text-warning" },
	unknown: { label: "Connectivity unknown", icon: CircleHelp, tone: "text-muted-foreground" },
} as const;

function StatusBlock({ server }: { server: ServerRecord }) {
	const canAlert = useHasCapability("alerts.manage");
	const state = STATES[server.connectivity_status] ?? STATES.unknown;
	const Icon = state.icon;

	return (
		<div className="flex flex-col gap-1.5 bg-card px-4 py-[14px] xl:w-[236px] xl:shrink-0">
			<div className="flex items-center gap-2">
				<Icon className={cn("size-4 shrink-0", state.tone)} aria-hidden />
				<span className="text-[14px] font-semibold text-foreground">{state.label}</span>
			</div>
			<span className="text-[12px] text-subtle">
				Checked {relativeTime(server.connectivity_checked_at)} · every 60 s
			</span>
			{canAlert ? (
				<Link
					to="/alerts"
					className="flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
				>
					<BellPlus className="size-3" aria-hidden />
					Alert on connectivity
				</Link>
			) : null}
		</div>
	);
}

function Cell({
	label,
	value,
	children,
}: {
	label: string;
	value: ReactNode;
	children: ReactNode;
}) {
	return (
		<div role="group" aria-label={label} className="flex flex-col gap-2 bg-card px-4 py-[14px]">
			<div className="flex items-center gap-1.5">
				<span className="truncate text-[12px] font-medium text-muted-foreground" title={label}>
					{label}
				</span>
				<span className="flex-1" />
				{value}
			</div>
			{children}
		</div>
	);
}

function Value({ children }: { children: ReactNode }) {
	return (
		<span className="shrink-0 font-mono text-[13px] font-semibold whitespace-nowrap text-foreground">
			{children}
		</span>
	);
}

function Sparkline({
	label,
	samples,
	probe,
}: {
	label: string;
	samples: ServerConnectivityRawRecord[];
	probe: ProbeName;
}) {
	const bars = probeSeries(samples, probe);

	return (
		<div
			role="img"
			aria-label={label}
			className="flex h-6 items-end justify-end gap-px overflow-hidden"
		>
			{bars.length === 0 ? (
				<div className="h-px w-full bg-border" />
			) : (
				bars.map((bar, index) => (
					<span
						key={index}
						className={cn(
							"w-[2px] min-w-px shrink",
							bar.failed ? "bg-destructive" : bar.latest ? "bg-primary" : "bg-primary/40",
						)}
						style={{ height: bar.height }}
					/>
				))
			)}
		</div>
	);
}

function p95Text(value: number | null): string {
	return value === null ? "p95 —" : `p95 ${value} ms`;
}

function ProbeCell({
	name,
	probe,
	server,
	samples,
}: {
	name: string;
	probe: ProbeName;
	server: ServerRecord;
	samples: ServerConnectivityRawRecord[];
}) {
	const details = server.connectivity_details;
	const value = probeValue(samples, details, probe);
	const p95 = probeP95(samples, probe);
	const failure = probe === "dns" ? latestFailure(samples, probe) : null;

	let footer: ReactNode;
	if (probe === "internet") {
		footer = `${INTERNET_PROBE_TARGET} · ${p95Text(p95)}`;
	} else if (probe === "dns") {
		footer = failure ? (
			<>
				<TriangleAlert className="size-3 shrink-0 text-warning" aria-hidden />
				{failure.count} failed {failure.count === 1 ? "lookup" : "lookups"} at{" "}
				{formatClock(failure.at)}
			</>
		) : (
			p95Text(p95)
		);
	} else {
		const method = latestGatewayMethod(samples);
		footer = method ? `Default gateway · via ${method}` : "Default gateway";
	}

	return (
		<Cell label={name} value={<Value>{value === null ? "—" : `${value} ms`}</Value>}>
			<Sparkline
				label={probeSummaryLabel(name, samples, details, probe)}
				samples={samples}
				probe={probe}
			/>
			<div
				className={cn(
					"flex items-center gap-1.5 text-[11px]",
					failure ? "text-muted-foreground" : "text-subtle",
				)}
			>
				{footer}
			</div>
		</Cell>
	);
}

function HttpCell({
	server,
	checks,
	checksKnown,
}: {
	server: ServerRecord;
	checks: HealthCheckRecord[];
	checksKnown: boolean;
}) {
	const canViewChecks = useHasCapability("health.view");
	const http = server.connectivity_details?.http;
	const probes = checks.filter(
		(check) => check.enabled && (check.check_type === "http" || check.check_type === "tcp"),
	);
	const failing = [...probes]
		.filter((check) => check.status === "unhealthy")
		.sort((a, b) => a.name.localeCompare(b.name))[0];

	let summary: ReactNode;
	if (http) {
		summary = `Passing in the last 15 min · avg ${Math.round(http.latency_ms)} ms`;
	} else if (!checksKnown) {
		summary = "—";
	} else if (probes.length > 0) {
		summary = "No results in the last 15 min";
	} else {
		summary = (
			<>
				<span>No HTTP or TCP checks yet</span>
				{canViewChecks ? (
					<>
						{" · "}
						<Link
							to={`/health-checks?server=${server.id}`}
							className="font-medium text-primary hover:underline"
						>
							Add a health check
						</Link>
					</>
				) : null}
			</>
		);
	}

	return (
		<Cell
			label="HTTP & TCP checks"
			value={http ? <Value>{`${http.ok} / ${http.total}`}</Value> : null}
		>
			<span className="text-[11px] text-subtle">{summary}</span>
			{checksKnown && failing ? (
				<div className="flex items-center gap-1.5">
					<CircleX className="size-3 shrink-0 text-destructive" aria-hidden />
					<span className="truncate text-[12px] font-medium text-foreground" title={failing.name}>
						{failing.name}
					</span>
					<span className="text-[11px] text-subtle">failing</span>
				</div>
			) : null}
		</Cell>
	);
}

export function ConnectivityStrip({
	server,
	samples,
	checks,
	checksKnown,
}: ConnectivityStripProps) {
	return (
		<section
			aria-label="Connectivity"
			className="flex flex-col gap-px overflow-hidden rounded-[10px] border border-border bg-border leading-[normal] xl:flex-row"
		>
			<StatusBlock server={server} />
			<div className="grid grid-cols-1 gap-px md:grid-cols-2 xl:flex-1 xl:grid-cols-[repeat(3,minmax(0,1fr))_236px]">
				<ProbeCell name="Internet" probe="internet" server={server} samples={samples} />
				<ProbeCell name="DNS" probe="dns" server={server} samples={samples} />
				<ProbeCell name="Gateway" probe="gateway" server={server} samples={samples} />
				<HttpCell server={server} checks={checks} checksKnown={checksKnown} />
			</div>
		</section>
	);
}
