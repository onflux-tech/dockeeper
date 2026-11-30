import { Archive, BellRing, Boxes, Server, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
	OVERVIEW_RANGES,
	countLabel,
	formatClock,
	formatSince,
	type OverviewCounts,
	type OverviewRange,
	type OverviewSourceState,
} from "@/lib/overview";
import { cn } from "@/lib/utils";

type StatsSources = Record<"servers" | "containers" | "alerts" | "backups", OverviewSourceState>;

interface OverviewStatsProps {
	counts: OverviewCounts;
	sources: StatsSources;
	staleAt: number | null;
	range: OverviewRange;
}

function serversMeta(servers: OverviewCounts["servers"]): string {
	const first = servers.notOnline[0];
	if (!first) return "All agents connected";

	let label: string;
	if (first.status === "offline") label = `${first.name} offline ${formatSince(first.last_seen)}`;
	else if (first.status === "pending") label = `${first.name} hasn't connected yet`;
	else label = `${first.name} in error`;

	const more = servers.notOnline.length - 1;
	return more > 0 ? `${label} +${more} more` : label;
}

function alertsMeta(alerts: OverviewCounts["alerts"]): string {
	if (alerts.firing === 0) return "All clear";
	const servers = `${alerts.servers} ${alerts.servers === 1 ? "server" : "servers"}`;
	if (alerts.unresolved === 0) return `on ${servers}`;
	if (alerts.servers === 0) return "across targets";
	return `on ${servers} + ${alerts.unresolved} across targets`;
}

function containersMeta(containers: OverviewCounts["containers"]): string {
	if (!containers.offline) {
		return `${containers.running} running · ${containers.stopped} stopped`;
	}
	const more = containers.offline.more > 0 ? ` (+${containers.offline.more} more offline)` : "";
	return `Includes ${containers.offline.containers} on ${containers.offline.name}${more}, last seen ${formatClock(
		containers.offline.lastSeen,
	)}`;
}

function backupsMeta(backups: OverviewCounts["backups"], short: string): string {
	const next = backups.next
		? backups.next.eta === "now"
			? " · next run now"
			: ` · next run in ${backups.next.eta}`
		: "";
	const capped = backups.capped ? " · latest 200" : "";
	if (backups.total === 0) return `No backups in the last ${short}${next}${capped}`;
	if (backups.failed > 0) return `${backups.failed} failed${next}${capped}`;
	return `All succeeded${next}${capped}`;
}

function KpiTile({
	icon: Icon,
	label,
	value,
	meta,
	source,
	stale,
	iconClassName,
	valueClassName,
}: {
	icon: LucideIcon;
	label: string;
	value: string;
	meta: string;
	source: OverviewSourceState;
	stale: string | null;
	iconClassName?: string;
	valueClassName?: string;
}) {
	return (
		<div data-slot="kpi" className="flex flex-col gap-2 bg-card px-5 py-[18px]">
			<div className="flex items-center gap-2">
				<Icon className={cn("size-4 text-subtle", iconClassName)} aria-hidden />
				<span className="text-[13px] font-medium text-muted-foreground">{label}</span>
			</div>
			{source.pending ? (
				<>
					<Skeleton className="h-[30px] w-16" />
					<Skeleton className="h-3 w-28" />
				</>
			) : (
				<>
					<span
						className={cn(
							"text-[30px] leading-none font-semibold tracking-[-0.8px]",
							source.error && "text-muted-foreground",
							valueClassName,
						)}
					>
						{source.error ? "—" : value}
					</span>
					<span className="text-[12px] text-subtle">
						{source.error ? "Couldn't load" : (stale ?? meta)}
					</span>
				</>
			)}
		</div>
	);
}

export function OverviewStats({ counts, sources, staleAt, range }: OverviewStatsProps) {
	const short = OVERVIEW_RANGES.find((option) => option.value === range)?.short ?? "24h";
	const stale = staleAt !== null ? `as of ${formatClock(staleAt)}` : null;
	const serverValue = `${counts.servers.online}/${counts.servers.total}${
		counts.servers.capped ? "+" : ""
	}`;

	return (
		<div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border xl:grid-cols-4">
			<KpiTile
				icon={Server}
				label="Servers online"
				value={serverValue}
				meta={serversMeta(counts.servers)}
				source={sources.servers}
				stale={stale}
			/>
			<KpiTile
				icon={Boxes}
				label="Containers"
				value={countLabel(counts.containers.total, false)}
				meta={containersMeta(counts.containers)}
				source={sources.containers}
				stale={stale}
			/>
			<KpiTile
				icon={BellRing}
				label="Firing alerts"
				value={countLabel(counts.alerts.firing, counts.alerts.capped)}
				meta={alertsMeta(counts.alerts)}
				source={sources.alerts}
				stale={stale}
				iconClassName="text-destructive"
				valueClassName={counts.alerts.firing > 0 ? "text-destructive" : undefined}
			/>
			<KpiTile
				icon={Archive}
				label={`Backups · ${short}`}
				value={`${counts.backups.succeeded}/${countLabel(
					counts.backups.total,
					counts.backups.capped,
				)}`}
				meta={backupsMeta(counts.backups, short)}
				source={sources.backups}
				stale={stale}
			/>
		</div>
	);
}
