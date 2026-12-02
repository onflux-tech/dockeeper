import {
	Box,
	ChevronDown,
	CircleCheck,
	CircleHelp,
	CirclePause,
	CircleX,
	Cog,
	Ellipsis,
	ExternalLink,
	Hexagon,
	Lock,
	LockOpen,
	Plus,
	Search,
	Terminal,
	TriangleAlert,
} from "lucide-react";
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { relativeTime } from "@/lib/format";
import {
	addCheckTarget,
	instanceKey,
	instanceState,
	openSiteUrl,
	routeLabel,
	sortProblemsFirst,
	unitLabel,
	type ResolvedUpstream,
	type RouteRow,
	type RouteStatus,
} from "@/lib/proxy-routes";
import { cn } from "@/lib/utils";
import type { ProxyInstanceRecord } from "@/types/pocketbase";

const PAGE_SIZE = 11;
const GRID =
	"grid grid-cols-[minmax(140px,1fr)_minmax(110px,176px)_60px_128px_104px_60px] items-center gap-3 px-4";
const PINNED = "sticky left-0 z-10 -ml-4 self-stretch pl-4";
const REVEAL =
	"opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100";

interface ProxyRoutesPanelProps {
	rows: RouteRow[];
	instances: ProxyInstanceRecord[];
	totalRoutes: number;
	serverId: string;
	canManageChecks: boolean;
	routesFailed: boolean;
	partialError: boolean;
	onRetry: () => void;
	onSelectRoute: (key: string, trigger: HTMLElement | null) => void;
	onAddCheck: (target: ResolvedUpstream, trigger: HTMLElement | null) => void;
}

function plural(count: number, word: string): string {
	return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function matchesSearch(row: RouteRow, needle: string): boolean {
	if (!needle) return true;
	const haystack = [
		row.route.name,
		...(row.route.hosts ?? []),
		...(row.route.upstreams ?? []),
		...row.resolved.map((upstream) => upstream.label),
	];
	return haystack.some((value) => value.toLowerCase().includes(needle));
}

function isProblemInstance(instance: ProxyInstanceRecord): boolean {
	return instanceState(instance) === "stopped" || instance.status === "degraded";
}

function InstanceLine({ instance }: { instance: ProxyInstanceRecord }) {
	const count = instance.routes_count ?? 0;
	const Icon = instance.source === "docker" ? Box : Cog;
	const title = instance.version ? `${instance.kind} ${instance.version}` : instance.kind;
	const stopped = instanceState(instance) === "stopped";
	const seen = `seen ${relativeTime(instance.last_seen)}`;

	let warning: string | null = null;
	let facts: string[];
	if (stopped) {
		warning = `${unitLabel(instance)} is stopped`;
		facts = [
			...(instance.config_path ? [instance.config_path] : []),
			`${plural(count, "route")} still in config`,
		];
	} else if (instance.status === "degraded") {
		warning = "Some upstreams aren't reachable";
		facts = [plural(count, "route"), seen];
	} else {
		const owner =
			instance.source === "docker"
				? `container ${instance.app}`
				: instance.source === "systemd"
					? `service ${unitLabel(instance)}`
					: `process ${instance.app}`;
		facts = [
			owner,
			...(instance.admin_url
				? [`API ${instance.admin_url.replace(/^[a-z]+:\/\//i, "").replace(/\/$/, "")}`]
				: []),
			plural(count, "route"),
			seen,
		];
	}

	return (
		<li className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px]">
			<Icon className="size-3 shrink-0 text-subtle" aria-hidden />
			<span className="font-medium text-foreground">{title}</span>
			{warning ? (
				<>
					<TriangleAlert className="size-3 shrink-0 text-warning" aria-hidden />
					<span className="text-muted-foreground">{warning}</span>
				</>
			) : null}
			<span className="min-w-0 break-words text-subtle">{`· ${facts.join(" · ")}`}</span>
		</li>
	);
}

function UpstreamCell({ resolved }: { resolved: ResolvedUpstream[] }) {
	const first = resolved[0];
	if (!first) return <span className="font-mono text-[12px] text-subtle">—</span>;

	let icon: ReactNode = null;
	if (first.kind === "container") {
		icon = <Box className="size-3 shrink-0 text-subtle" aria-hidden />;
	} else if (first.kind === "host_app") {
		const source = first.hostApp?.source;
		const Icon = source === "pm2" ? Hexagon : source === "process" ? Terminal : Cog;
		icon = <Icon className="size-3 shrink-0 text-subtle" aria-hidden />;
	}

	return (
		<span className="flex min-w-0 items-center gap-1.5">
			{icon}
			<span
				title={first.label}
				className={cn(
					"truncate text-[12px]",
					first.kind === "raw" ? "font-mono text-subtle" : "font-medium text-foreground",
				)}
			>
				{first.label}
			</span>
			{first.kind === "host_app" && first.port !== null ? (
				<span className="shrink-0 font-mono text-[11px] text-subtle">{`:${first.port}`}</span>
			) : null}
			{resolved.length > 1 ? (
				<span className="shrink-0 font-mono text-[11px] text-subtle">{`+${resolved.length - 1}`}</span>
			) : null}
		</span>
	);
}

function CheckCell({
	row,
	canManageChecks,
	onAddCheck,
}: {
	row: RouteRow;
	canManageChecks: boolean;
	onAddCheck: (target: ResolvedUpstream) => void;
}) {
	const check = row.check;

	switch (check.kind) {
		case "passing":
			return (
				<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
					<CircleCheck className="size-[13px] shrink-0 text-primary" aria-hidden />
					{check.ms === null ? "Passing" : `Passing · ${check.ms} ms`}
				</span>
			);
		case "failing":
			return (
				<span className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
					<CircleX className="size-[13px] shrink-0 text-destructive" aria-hidden />
					{`Failing · ${check.failures}×`}
				</span>
			);
		case "paused":
			return (
				<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
					<CirclePause className="size-[13px] shrink-0" aria-hidden />
					Check paused
				</span>
			);
		case "pending":
			return (
				<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
					<CircleHelp className="size-[13px] shrink-0" aria-hidden />
					No result yet
				</span>
			);
		case "missing": {
			const target = addCheckTarget(row);
			if (!target) return <span className="text-[12px] text-subtle">—</span>;
			return canManageChecks ? (
				<button
					type="button"
					onClick={() => onAddCheck(target)}
					className="flex items-center gap-1.5 rounded-[4px] text-[12px] font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
				>
					<Plus className="size-3 shrink-0" aria-hidden />
					Add check
				</button>
			) : (
				<span className="text-[12px] text-subtle">No check</span>
			);
		}
		case "unavailable":
			return (
				<span className="text-[12px] text-subtle" title="Health checks unavailable">
					—
				</span>
			);
		default:
			return <span className="text-[12px] text-subtle">—</span>;
	}
}

function StatusCell({ status }: { status: RouteStatus }) {
	switch (status) {
		case "Active":
			return (
				<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
					<span className="size-1.5 rounded-full bg-primary" aria-hidden />
					Active
				</span>
			);
		case "Unknown":
			return (
				<span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
					<CircleHelp className="size-[13px] shrink-0" aria-hidden />
					Unknown
				</span>
			);
		case "Disabled":
			return (
				<span className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
					<CirclePause className="size-[13px] shrink-0 text-warning" aria-hidden />
					Disabled
				</span>
			);
		default:
			return (
				<span className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
					<TriangleAlert className="size-[13px] shrink-0 text-warning" aria-hidden />
					{status}
				</span>
			);
	}
}

function RouteRowView({
	row,
	canManageChecks,
	registerButton,
	onSelect,
	onAddCheck,
}: {
	row: RouteRow;
	canManageChecks: boolean;
	registerButton: (key: string, element: HTMLButtonElement | null) => void;
	onSelect: (key: string) => void;
	onAddCheck: (target: ResolvedUpstream, key: string) => void;
}) {
	const { route } = row;
	const label = routeLabel(route);
	const hosts = route.hosts ?? [];
	const middlewares = route.middlewares ?? [];
	const url = openSiteUrl(route);
	const path = route.paths?.[0] ?? "/";
	const addTarget = canManageChecks ? addCheckTarget(row) : null;

	let sub: string;
	if (hosts.length === 0) {
		sub = `no host rule · ${plural(middlewares.length, "middleware")}`;
	} else if (hosts.length > 1) {
		sub = `+${plural(hosts.length - 1, "host")} · ${path}`;
	} else if (route.provider === "nginx") {
		sub = `${path} · from nginx`;
	} else if (middlewares.length > 0) {
		sub = `${path} · ${plural(middlewares.length, "middleware")}`;
	} else {
		sub = path;
	}

	function handleRowClick(event: MouseEvent<HTMLDivElement>) {
		const target = event.target;
		if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
		if (target.closest("a, button, [role='menuitem']")) return;
		onSelect(row.key);
	}

	return (
		<div
			role="row"
			onClick={handleRowClick}
			className={cn(
				GRID,
				"group h-[44px] cursor-pointer border-t border-border hover:bg-secondary",
			)}
		>
			<div
				role="cell"
				className={cn(
					PINNED,
					"flex min-w-0 flex-col justify-center gap-0.5 bg-card group-hover:bg-secondary",
				)}
			>
				<span className="flex min-w-0 items-center">
					<button
						type="button"
						ref={(element) => registerButton(row.key, element)}
						onClick={() => onSelect(row.key)}
						aria-label={`Open details for ${label}`}
						title={label}
						data-route-key={row.key}
						className="truncate rounded-[4px] text-left text-[13px] font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring"
					>
						{label}
					</button>
				</span>
				<span className="truncate font-mono text-[11px] text-subtle" title={sub}>
					{sub}
				</span>
			</div>
			<div role="cell" className="min-w-0">
				<UpstreamCell resolved={row.resolved} />
			</div>
			<div role="cell">
				<span
					className={cn(
						"flex items-center gap-1.5 text-[12px]",
						route.tls ? "text-muted-foreground" : "text-subtle",
					)}
				>
					{route.tls ? (
						<Lock className="size-3 shrink-0" aria-hidden />
					) : (
						<LockOpen className="size-3 shrink-0" aria-hidden />
					)}
					{route.tls ? "TLS" : "HTTP"}
				</span>
			</div>
			<div role="cell">
				<CheckCell
					row={row}
					canManageChecks={canManageChecks}
					onAddCheck={(target) => onAddCheck(target, row.key)}
				/>
			</div>
			<div role="cell">
				<StatusCell status={row.status} />
			</div>
			<div role="cell" className="flex items-center justify-end gap-1">
				{url ? (
					<a
						href={url}
						target="_blank"
						rel="noopener noreferrer"
						aria-label={`Open ${label}`}
						className={cn(
							"inline-flex size-7 items-center justify-center rounded-[6px] border border-border bg-card text-foreground",
							REVEAL,
						)}
					>
						<ExternalLink className="size-3.5" aria-hidden />
					</a>
				) : null}
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={`Route actions for ${label}`}
							className={cn("size-7 text-subtle", REVEAL)}
						>
							<Ellipsis className="size-[15px]" aria-hidden />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuItem onSelect={() => onSelect(row.key)}>View details</DropdownMenuItem>
						{url ? (
							<DropdownMenuItem asChild>
								<a href={url} target="_blank" rel="noopener noreferrer">
									Open site
								</a>
							</DropdownMenuItem>
						) : (
							<DropdownMenuItem disabled>Open site</DropdownMenuItem>
						)}
						{addTarget ? (
							<DropdownMenuItem onSelect={() => onAddCheck(addTarget, row.key)}>
								Add check
							</DropdownMenuItem>
						) : null}
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</div>
	);
}

export function ProxyRoutesPanel({
	rows,
	instances,
	totalRoutes,
	serverId,
	canManageChecks,
	routesFailed,
	partialError,
	onRetry,
	onSelectRoute,
	onAddCheck,
}: ProxyRoutesPanelProps) {
	const [kind, setKind] = useState<string>("all");
	const [search, setSearch] = useState("");
	const [expanded, setExpanded] = useState(false);
	const buttons = useRef(new Map<string, HTMLButtonElement>());

	const needle = search.trim().toLowerCase();
	const searched = useMemo(() => rows.filter((row) => matchesSearch(row, needle)), [rows, needle]);
	const kinds = useMemo(
		() => [...new Set(instances.map((instance) => instance.kind))],
		[instances],
	);
	const shown = useMemo(
		() =>
			sortProblemsFirst(
				kind === "all" ? searched : searched.filter((row) => row.instance?.kind === kind),
			),
		[searched, kind],
	);
	const visible = expanded ? shown : shown.slice(0, PAGE_SIZE);
	const cut = !expanded && shown.length > PAGE_SIZE;
	const unread = routesFailed && rows.length === 0;

	function registerButton(key: string, element: HTMLButtonElement | null) {
		if (element) buttons.current.set(key, element);
		else buttons.current.delete(key);
	}

	function select(key: string) {
		onSelectRoute(key, buttons.current.get(key) ?? null);
	}

	function addCheck(target: ResolvedUpstream, key: string) {
		onAddCheck(target, buttons.current.get(key) ?? null);
	}

	function showAll() {
		const firstHidden = shown[PAGE_SIZE]?.key ?? "";
		flushSync(() => setExpanded(true));
		buttons.current.get(firstHidden)?.focus();
	}

	function clearFilter() {
		setSearch("");
		setKind("all");
	}

	let body: ReactNode;
	if (rows.length === 0) {
		body = (
			<div className="border-t border-border px-4 py-8 text-center text-[13px] text-muted-foreground">
				{routesFailed ? "Couldn't load the routes of these proxies" : "No routes yet"}
			</div>
		);
	} else if (shown.length === 0) {
		body = (
			<div className="flex flex-col items-center gap-2 border-t border-border px-4 py-8 text-[13px] text-muted-foreground">
				<span>{needle ? `No routes match "${search.trim()}"` : `No ${kind} routes`}</span>
				<Button type="button" variant="ghost" size="sm" onClick={clearFilter}>
					Clear filter
				</Button>
			</div>
		);
	} else {
		body = (
			<div className="relative scroll-pl-[168px] overflow-x-auto">
				<div role="table" aria-label="Proxy routes" className="min-w-[694px]">
					<div role="rowgroup">
						<div
							role="row"
							className={cn(
								GRID,
								"h-[34px] border-t border-border bg-background text-[12px] font-medium text-subtle",
							)}
						>
							<div role="columnheader" className={cn(PINNED, "flex items-center bg-background")}>
								Route
							</div>
							<div role="columnheader">Upstream</div>
							<div role="columnheader">TLS</div>
							<div role="columnheader">Check</div>
							<div role="columnheader">Status</div>
							<div role="columnheader">
								<span className="sr-only">Actions</span>
							</div>
						</div>
					</div>
					<div role="rowgroup">
						{visible.map((row) => (
							<RouteRowView
								key={row.key}
								row={row}
								canManageChecks={canManageChecks}
								registerButton={registerButton}
								onSelect={select}
								onAddCheck={addCheck}
							/>
						))}
					</div>
				</div>
			</div>
		);
	}

	return (
		<section className="flex flex-col overflow-hidden rounded-[10px] border border-border bg-card leading-[normal]">
			<div className="flex flex-col gap-3 px-4 py-[14px]">
				<div className="flex flex-wrap items-center gap-2.5">
					<h3 className="text-[14px] font-semibold text-foreground">Proxy routes</h3>
					<div className="max-sm:w-full">
						<div className="flex w-fit gap-0.5 rounded-[8px] border border-border bg-background p-0.5">
							<SegmentButton
								label="All"
								count={unread ? undefined : searched.length}
								pressed={kind === "all"}
								onClick={() => setKind("all")}
							/>
							{kinds.map((entry) => (
								<SegmentButton
									key={entry}
									label={entry}
									count={
										unread
											? undefined
											: searched.filter((row) => row.instance?.kind === entry).length
									}
									pressed={kind === entry}
									warn={instances.some(
										(instance) => instance.kind === entry && isProblemInstance(instance),
									)}
									onClick={() => setKind(entry)}
								/>
							))}
						</div>
					</div>
					<span className="flex-1" />
					<label className="flex h-[30px] w-full sm:w-[224px] items-center gap-2 rounded-[8px] border border-border bg-background px-2.5 focus-within:border-ring">
						<Search className="size-[13px] shrink-0 text-subtle" aria-hidden />
						<input
							type="text"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							placeholder="Filter by host or upstream"
							aria-label="Filter by host or upstream"
							className="min-w-0 flex-1 bg-transparent text-[12px] text-foreground outline-none placeholder:text-subtle"
						/>
					</label>
				</div>
				{instances.length > 0 ? (
					<ul aria-label="Proxy instances" className="flex flex-col gap-1.5">
						{instances.map((instance) => (
							<InstanceLine key={instanceKey(instance)} instance={instance} />
						))}
					</ul>
				) : null}
			</div>
			{partialError ? (
				<div
					role="status"
					className="flex items-center gap-2 border-t border-warning/20 bg-warning/[0.08] px-4 py-2 text-[12px] text-muted-foreground"
				>
					<TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
					<span className="flex-1">Some proxy data couldn't be loaded</span>
					<Button type="button" variant="ghost" size="sm" onClick={onRetry}>
						Retry
					</Button>
				</div>
			) : null}
			{body}
			{shown.length > 0 ? (
				<div className="flex h-10 items-center gap-2 border-t border-border px-4 text-[12px] text-subtle">
					<span>
						{cut
							? `Showing ${PAGE_SIZE} of ${shown.length} · problems first`
							: plural(shown.length, "route")}
					</span>
					{cut ? (
						<button
							type="button"
							onClick={showAll}
							className="ml-auto flex items-center gap-1 rounded-[4px] text-[12px] font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
						>
							{`Show all ${shown.length}`}
							<ChevronDown className="size-[13px]" aria-hidden />
						</button>
					) : null}
				</div>
			) : null}
			{totalRoutes > rows.length ? (
				<p className="border-t border-border px-4 py-2 text-[12px] text-muted-foreground">
					Showing the first {rows.length} of {totalRoutes} routes.{" "}
					<Link
						to={`/servers/${serverId}/proxies`}
						className="font-medium text-primary hover:underline"
					>
						Open Proxies
					</Link>{" "}
					for the full list.
				</p>
			) : null}
		</section>
	);
}

function SegmentButton({
	label,
	count,
	pressed,
	warn = false,
	onClick,
}: {
	label: string;
	count: number | undefined;
	pressed: boolean;
	warn?: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-pressed={pressed}
			aria-label={count === undefined ? label : `${label} ${count}`}
			onClick={onClick}
			className={cn(
				"flex h-6 items-center gap-1.5 rounded-[6px] px-[9px] text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-ring",
				pressed ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
			)}
		>
			{warn ? <TriangleAlert className="size-[11px] shrink-0 text-warning" aria-hidden /> : null}
			<span>{label}</span>
			{count === undefined ? null : (
				<span className="font-mono text-[11px] font-normal text-subtle">{count}</span>
			)}
		</button>
	);
}
