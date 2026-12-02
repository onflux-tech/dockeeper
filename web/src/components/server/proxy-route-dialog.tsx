import {
	CircleCheck,
	CircleHelp,
	CirclePause,
	ExternalLink,
	HeartPulse,
	Lock,
	Route,
	TriangleAlert,
	X,
	type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { relativeTime } from "@/lib/format";
import {
	addCheckTarget,
	openSiteUrl,
	routeLabel,
	unitLabel,
	type ResolvedUpstream,
	type RouteCheck,
	type RouteRow,
	type RouteStatus,
} from "@/lib/proxy-routes";
import { cn } from "@/lib/utils";
import type { HealthCheckRecord } from "@/types/pocketbase";

interface ProxyRouteDialogProps {
	row: RouteRow | undefined;
	stale: boolean;
	serverId: string;
	serverName: string;
	canViewChecks: boolean;
	canManageChecks: boolean;
	returnFocusTo: () => HTMLElement | null;
	onClose: () => void;
	onAddCheck: (target: ResolvedUpstream) => void;
}

const CHECK_ACTION =
	"shrink-0 rounded-[4px] text-[12px] font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring";

const STATUS_PILLS: Record<RouteStatus, { icon: LucideIcon; tone: string; surface: string }> = {
	Active: { icon: CircleCheck, tone: "text-primary", surface: "bg-primary/[0.12]" },
	"App stopped": { icon: TriangleAlert, tone: "text-warning", surface: "bg-warning/[0.12]" },
	Degraded: { icon: TriangleAlert, tone: "text-warning", surface: "bg-warning/[0.12]" },
	Disabled: { icon: CirclePause, tone: "text-muted-foreground", surface: "bg-secondary" },
	Unknown: { icon: CircleHelp, tone: "text-muted-foreground", surface: "bg-secondary" },
};

function describeCheck(check: HealthCheckRecord): string {
	if (check.check_type === "tcp") return `TCP ${check.host}:${check.port}`;
	if (check.check_type === "process") return `Process ${check.app_name}`;
	return `HTTP ${check.method || "GET"} ${check.url_path || "/"} expects ${check.expected_status}`;
}

function checkDetail(check: HealthCheckRecord): string {
	const parts = [describeCheck(check)];
	if (check.last_status_code > 0) parts.push(`last answer ${check.last_status_code}`);
	parts.push(relativeTime(check.last_check_at));
	return parts.join(" · ");
}

function Pill({
	icon: Icon,
	tone = "text-muted-foreground",
	surface = "bg-secondary",
	children,
}: {
	icon?: LucideIcon;
	tone?: string;
	surface?: string;
	children: ReactNode;
}) {
	return (
		<span
			className={cn(
				"flex items-center gap-[5px] rounded-[12px] px-[9px] py-[3px] text-[12px]",
				surface,
				tone,
			)}
		>
			{Icon ? <Icon className="size-3 shrink-0" aria-hidden /> : null}
			{children}
		</span>
	);
}

function Fact({
	label,
	children,
	className,
}: {
	label: string;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("flex min-w-0 flex-col gap-1 px-[14px] py-2.5", className)}>
			<span className="text-[11px] text-subtle">{label}</span>
			<div className="break-words font-mono text-[12px] text-foreground">{children}</div>
		</div>
	);
}

function upstreamText(upstream: ResolvedUpstream): string {
	if (upstream.kind !== "host_app" || upstream.port === null) return upstream.label;
	return `${upstream.label}:${upstream.port}`;
}

function hasRedirectToHttps(middlewares: string[]): boolean {
	return middlewares.some((name) => /redirect/i.test(name) && /https/i.test(name));
}

function CheckBlock({
	row,
	serverId,
	canViewChecks,
	canManageChecks,
	onAddCheck,
}: {
	row: RouteRow;
	serverId: string;
	canViewChecks: boolean;
	canManageChecks: boolean;
	onAddCheck: (target: ResolvedUpstream) => void;
}) {
	const check: RouteCheck = row.check;
	if (check.kind === "unavailable") return null;

	const viewLink = canViewChecks ? (
		<Link to={`/health-checks?server=${serverId}`} className={CHECK_ACTION}>
			View check
		</Link>
	) : null;

	let title: string;
	let sub: string;
	let action: ReactNode = null;
	let failing = false;

	switch (check.kind) {
		case "failing":
			failing = true;
			title = `Health check failing · ${check.failures}×`;
			sub = checkDetail(check.check);
			action = viewLink;
			break;
		case "passing":
			title = check.ms === null ? "Health check passing" : `Health check passing · ${check.ms} ms`;
			sub = checkDetail(check.check);
			action = viewLink;
			break;
		case "pending":
			title = "Health check waiting for its first result";
			sub = describeCheck(check.check);
			action = viewLink;
			break;
		case "paused":
			title = "Health check paused";
			sub = describeCheck(check.check);
			action = viewLink;
			break;
		case "missing": {
			const target = addCheckTarget(row);
			title = "No health check";
			sub = "A check would tell you when this answers again.";
			action =
				canManageChecks && target ? (
					<button type="button" onClick={() => onAddCheck(target)} className={CHECK_ACTION}>
						Add check
					</button>
				) : null;
			break;
		}
		default:
			title = "No health check";
			if (row.resolved.length > 0) {
				sub = "Dockeeper can only check upstreams it can match to a container or host app.";
			} else if (hasRedirectToHttps(row.route.middlewares ?? [])) {
				sub = "This route sends traffic on to HTTPS and has no upstream to check.";
			} else {
				sub = "This route has no upstream to check.";
			}
	}

	return (
		<div
			className={cn(
				"flex items-center gap-3 bg-background px-[14px] py-3",
				failing ? "-ml-px border-l-2 border-l-destructive" : "rounded-[10px] border border-border",
			)}
		>
			<span
				className={cn(
					"flex size-7 shrink-0 items-center justify-center rounded-[8px]",
					failing ? "bg-destructive/[0.12]" : "border border-border bg-secondary",
				)}
			>
				<HeartPulse
					className={cn("size-[14px]", failing ? "text-destructive" : "text-foreground")}
					aria-hidden
				/>
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="text-[13px] font-medium text-foreground">{title}</span>
				<span className="text-[11px] leading-[15px] text-subtle">{sub}</span>
			</div>
			{action}
		</div>
	);
}

export function ProxyRouteDialog({
	row,
	stale,
	serverId,
	serverName,
	canViewChecks,
	canManageChecks,
	returnFocusTo,
	onClose,
	onAddCheck,
}: ProxyRouteDialogProps) {
	return (
		<Dialog open={row !== undefined} onOpenChange={(open) => (open ? undefined : onClose())}>
			{row ? (
				<DialogContent
					showCloseButton={false}
					className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto p-[21px] leading-[normal] shadow-[0_16px_48px_#00000099] sm:max-w-[492px]"
					onCloseAutoFocus={(event) => {
						const target = returnFocusTo();
						if (!target) return;
						event.preventDefault();
						target.focus({ preventScroll: true });
					}}
				>
					<RouteDetails
						row={row}
						stale={stale}
						serverId={serverId}
						serverName={serverName}
						canViewChecks={canViewChecks}
						canManageChecks={canManageChecks}
						onClose={onClose}
						onAddCheck={onAddCheck}
					/>
				</DialogContent>
			) : null}
		</Dialog>
	);
}

function RouteDetails({
	row,
	stale,
	serverId,
	serverName,
	canViewChecks,
	canManageChecks,
	onClose,
	onAddCheck,
}: Omit<ProxyRouteDialogProps, "returnFocusTo"> & { row: RouteRow }) {
	const { route, instance, status } = row;
	const label = routeLabel(route);
	const hosts = route.hosts ?? [];
	const paths = route.paths ?? [];
	const middlewares = route.middlewares ?? [];
	const url = openSiteUrl(route);
	const pill = STATUS_PILLS[status];
	const stopped = status === "App stopped";
	const kindLabel = instance
		? instance.version
			? `${instance.kind} ${instance.version}`
			: instance.kind
		: "proxy";
	const seen = instance ? ` · seen ${relativeTime(instance.last_seen)}` : "";
	const configPath = instance?.config_path ?? "";

	return (
		<>
			<div className="flex items-center gap-3">
				<span
					className={cn(
						"flex size-8 shrink-0 items-center justify-center rounded-[8px] border border-border bg-secondary",
						stopped && "border-0 bg-warning/[0.12]",
					)}
				>
					<Route
						className={cn("size-4", stopped ? "text-warning" : "text-foreground")}
						aria-hidden
					/>
				</span>
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<DialogTitle title={label} className="truncate text-[17px] font-semibold text-foreground">
						{label}
					</DialogTitle>
					<DialogDescription className="text-[12px] text-subtle">
						{`${kindLabel} · ${serverName}${seen}`}
					</DialogDescription>
				</div>
				<button
					type="button"
					onClick={onClose}
					aria-label="Close"
					className="flex size-7 shrink-0 items-center justify-center rounded-[6px] text-subtle hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
				>
					<X className="size-4" aria-hidden />
				</button>
			</div>

			{stale ? (
				<div className="flex items-center gap-2 rounded-[8px] border border-border bg-secondary px-3 py-2.5 text-[12px] text-foreground">
					<TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
					<span>This route is no longer reported. Showing the last known values.</span>
				</div>
			) : null}

			<div className="flex flex-wrap gap-2">
				<Pill icon={pill.icon} tone={pill.tone} surface={pill.surface}>
					{status}
				</Pill>
				<Pill icon={route.tls ? Lock : undefined}>{route.tls ? "TLS" : "HTTP"}</Pill>
				{route.provider ? <Pill>{route.provider}</Pill> : null}
			</div>

			{stopped && instance ? (
				<div className="flex items-start gap-2 rounded-[8px] border border-warning/20 bg-warning/[0.08] px-3 py-2.5">
					<TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
					<span className="text-[12px] leading-[17px] text-foreground">
						{configPath
							? `${unitLabel(instance)} is stopped. The route is still in ${configPath}, and nothing answers it.`
							: `${unitLabel(instance)} is stopped. The route is still reported, and nothing answers it.`}
					</span>
				</div>
			) : null}

			<div className="overflow-hidden rounded-[10px] ring-1 ring-border ring-inset">
				<div className="grid grid-cols-2">
					<Fact label="Host">
						{hosts.length > 0 ? (
							hosts.join(", ")
						) : (
							<span className="text-muted-foreground">No host rule · every host</span>
						)}
					</Fact>
					<Fact label="Path" className="shadow-[inset_1px_0_0_var(--border)]">
						{paths.length > 0 ? paths.join(", ") : "/"}
					</Fact>
				</div>
				<div className="grid grid-cols-2 border-t border-border">
					<Fact label="Upstreams">
						{row.resolved.length > 0 ? (
							row.resolved.map(upstreamText).join(", ")
						) : (
							<span className="text-subtle">—</span>
						)}
					</Fact>
					{middlewares.length > 0 || !configPath ? (
						<Fact label="Middlewares" className="shadow-[inset_1px_0_0_var(--border)]">
							{middlewares.length > 0 ? (
								<span className="flex flex-wrap gap-x-[5px] gap-y-1.5">
									{middlewares.map((name) => (
										<span
											key={name}
											className="min-w-0 rounded-[6px] px-2 py-0.5 font-mono text-[11px] break-all text-foreground ring-1 ring-border ring-inset"
										>
											{name}
										</span>
									))}
								</span>
							) : (
								<span className="text-subtle">—</span>
							)}
						</Fact>
					) : (
						<Fact label="Config" className="shadow-[inset_1px_0_0_var(--border)]">
							{configPath}
						</Fact>
					)}
				</div>
			</div>

			<CheckBlock
				row={row}
				serverId={serverId}
				canViewChecks={canViewChecks}
				canManageChecks={canManageChecks}
				onAddCheck={onAddCheck}
			/>

			<div className="flex items-center gap-2 pt-1">
				<span className="flex-1" />
				{url ? (
					<Button asChild variant="ghost">
						<a href={url} target="_blank" rel="noopener noreferrer">
							<ExternalLink className="size-3.5" aria-hidden />
							Open site
						</a>
					</Button>
				) : null}
				<Button type="button" onClick={onClose}>
					Close
				</Button>
			</div>
		</>
	);
}
