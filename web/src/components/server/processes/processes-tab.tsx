import { useEffect, useRef, useState } from "react";
import {
	ArrowDown,
	ArrowDownUp,
	ArrowDownWideNarrow,
	ArrowUp,
	ArrowUpAZ,
	ChevronDown,
	Cog,
	Hexagon,
	PanelRightOpen,
	RefreshCw,
	RotateCw,
	Search,
	Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useHostAction } from "@/hooks/use-host-actions";
import { useHasCapability } from "@/hooks/use-permissions";
import { agoLabel, compactBytes } from "@/lib/format";
import {
	filterProcesses,
	memoryShare,
	appSourceLabel,
	processApp,
	sortProcesses,
	type ProcessSegment,
	type ProcessSort,
} from "@/lib/process-view";
import { cn } from "@/lib/utils";
import type { HostAppRecord, HostProcessRecord, ServerRecord } from "@/types/pocketbase";
import { ProcessNamePanel } from "./process-name-panel";
import { RestartAppDialog } from "./restart-app-dialog";

const PREVIEW = 15;
const SEGMENTS: { key: ProcessSegment; label: string }[] = [
	{ key: "all", label: "All" },
	{ key: "in_app", label: "In an app" },
	{ key: "no_app", label: "No app" },
];
const SORTS: { key: ProcessSort; label: string; column: string }[] = [
	{ key: "cpu", label: "CPU avg", column: "CPU avg" },
	{ key: "memory", label: "Memory", column: "Memory" },
	{ key: "threads", label: "Threads", column: "Threads" },
	{ key: "name", label: "Process", column: "Process" },
	{ key: "pid", label: "PID", column: "PID" },
];
const ASCENDING: ProcessSort[] = ["name", "pid"];
const SOURCE_ICON = { systemd: Cog, pm2: Hexagon, process: Terminal };
const COLUMNS =
	"grid grid-cols-[minmax(0,1fr)_48px_92px_60px] items-center gap-2 px-4 md:grid-cols-[56px_minmax(120px,1fr)_minmax(0,130px)_64px_96px_52px_60px] @min-[760px]:grid-cols-[64px_minmax(0,1fr)_168px_72px_120px_56px_64px] @min-[760px]:gap-3";
const WIDE = "hidden md:block";

export function ProcessesTab({
	server,
	processes,
	apps,
	isOffline,
	onOpenApp,
}: {
	server: ServerRecord;
	processes: HostProcessRecord[];
	apps: HostAppRecord[];
	isOffline: boolean;
	onOpenApp: (app: HostAppRecord) => void;
}) {
	const canManage = useHasCapability("host.apps.manage");
	const action = useHostAction();
	const [segment, setSegment] = useState<ProcessSegment>("all");
	const [query, setQuery] = useState("");
	const [picked, setPicked] = useState<string | null>(null);
	const [sort, setSort] = useState<ProcessSort>("cpu");
	const [showAll, setShowAll] = useState(false);
	const [restarting, setRestarting] = useState<HostAppRecord | null>(null);
	const filterRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const target = event.target as HTMLElement | null;
			if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
			if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
			event.preventDefault();
			filterRef.current?.focus();
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);

	const exact = picked !== null && picked === query;
	const matching = sortProcesses(
		exact
			? filterProcesses(processes, apps, segment, "").filter((process) => process.name === picked)
			: filterProcesses(processes, apps, segment, query),
		sort,
	);
	const visible = showAll ? matching : matching.slice(0, PREVIEW);
	const reported = processes.reduce(
		(latest, process) => (process.last_seen > latest ? process.last_seen : latest),
		"",
	);
	const sortLabel = SORTS.find((item) => item.key === sort)?.label;

	return (
		<div className="flex flex-col gap-5 leading-[normal]">
			<div className="flex flex-wrap items-center gap-2">
				<div className="relative w-full sm:w-60">
					<Search
						className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle"
						aria-hidden
					/>
					<Input
						ref={filterRef}
						aria-label="Filter by name or unit"
						placeholder="Filter by name or unit"
						className="h-8 bg-card pr-8 pl-8 text-[13px] md:text-[13px]"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
					<kbd className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-[4px] border border-border bg-secondary px-[5px] font-mono text-[11px] text-muted-foreground">
						/
					</kbd>
				</div>
				<div className="flex gap-0.5 rounded-lg border border-border bg-card p-0.5">
					{SEGMENTS.map((item) => (
						<button
							key={item.key}
							type="button"
							aria-pressed={segment === item.key}
							className={cn(
								"flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
								segment === item.key ? "bg-secondary text-foreground" : "text-muted-foreground",
							)}
							onClick={() => setSegment(item.key)}
						>
							{item.label}{" "}
							<span className="font-mono text-[11px] font-normal text-subtle">
								{filterProcesses(processes, apps, item.key, "").length}
							</span>
						</button>
					))}
				</div>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							variant="outline"
							className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground has-[>svg]:px-2.5 data-[state=open]:border-primary data-[state=open]:bg-card"
						>
							<ArrowDownUp className="size-[13px]" />
							Sort: {sortLabel}
							<ChevronDown className="size-[13px]" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						align="start"
						className="w-44 rounded-[10px] border-border-strong bg-popover p-1.5 shadow-menu"
					>
						<DropdownMenuLabel className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-normal text-subtle">
							Sort by
						</DropdownMenuLabel>
						<DropdownMenuRadioGroup
							value={sort}
							onValueChange={(value) => setSort(value as ProcessSort)}
						>
							{SORTS.map((item) => {
								const Direction = ASCENDING.includes(item.key) ? ArrowUpAZ : ArrowDownWideNarrow;
								return (
									<DropdownMenuRadioItem
										key={item.key}
										value={item.key}
										className={cn(
											"h-8 pr-2.5 pl-2.5 text-[13px] [&>span:first-child]:hidden",
											item.key === sort && "bg-white/5",
										)}
									>
										{item.label}
										{item.key === sort ? (
											<Direction className="ml-auto size-3.5 text-primary!" aria-hidden />
										) : null}
									</DropdownMenuRadioItem>
								);
							})}
						</DropdownMenuRadioGroup>
					</DropdownMenuContent>
				</DropdownMenu>
				<span className="flex-1" />
				{reported ? <Updated at={reported} /> : null}
			</div>

			<div className="flex flex-col gap-5 xl:flex-row xl:items-start">
				<div className="min-w-0 flex-1 overflow-hidden rounded-[10px] border border-border bg-card">
					<ProcessTable
						processes={visible}
						apps={apps}
						hostMemory={server.mem_total}
						sort={sort}
						canRestart={canManage && !isOffline}
						onOpenApp={onOpenApp}
						onRestart={setRestarting}
					/>
					<div className="flex min-h-[39.5px] items-center gap-3 border-t border-border px-4 text-xs">
						<span className="text-subtle">
							Showing {visible.length} of {matching.length}
						</span>
						<span className="flex-1" />
						{visible.length < matching.length ? (
							<button
								type="button"
								className="flex items-center gap-1 rounded-sm font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => setShowAll(true)}
							>
								Show all {matching.length}
								<ChevronDown className="size-[13px]" aria-hidden />
							</button>
						) : null}
					</div>
				</div>
				<ProcessNamePanel
					processes={processes}
					hostMemory={server.mem_total}
					onPick={(name) => {
						setSegment("all");
						setQuery(name);
						setPicked(name);
					}}
				/>
			</div>

			{restarting ? (
				<RestartAppDialog
					app={restarting}
					serverName={server.name}
					onClose={() => setRestarting(null)}
					onConfirm={() => {
						action.mutate({
							serverID: server.id,
							source: restarting.source,
							name: restarting.name,
							action: "restart",
						});
						setRestarting(null);
					}}
				/>
			) : null}
		</div>
	);
}

function Updated({ at }: { at: string }) {
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, []);

	const seconds = Math.max(0, Math.floor((now - new Date(at).getTime()) / 1000));

	return (
		<span className="flex items-center gap-1.5 text-xs text-subtle">
			<RefreshCw className="size-3 shrink-0" aria-hidden />
			Updated {seconds < 60 ? `${seconds}s ago` : agoLabel(at)} · agent reports every 15 s
		</span>
	);
}

export function ProcessTable({
	processes,
	apps,
	hostMemory,
	sort,
	canRestart = false,
	onOpenApp,
	onRestart,
}: {
	processes: HostProcessRecord[];
	apps: HostAppRecord[];
	hostMemory: number;
	sort: ProcessSort;
	canRestart?: boolean;
	onOpenApp?: (app: HostAppRecord) => void;
	onRestart?: (app: HostAppRecord) => void;
}) {
	const head = (key: ProcessSort, className?: string) => {
		const active = sort === key;
		const Arrow = ASCENDING.includes(key) ? ArrowUp : ArrowDown;
		return (
			<span
				className={cn(
					"flex items-center gap-1 whitespace-nowrap",
					active && "text-foreground",
					className,
				)}
			>
				{SORTS.find((item) => item.key === key)?.column}
				{active ? <Arrow className="size-[11px]" aria-hidden /> : null}
			</span>
		);
	};

	return (
		<div className="@container">
			<div className={cn(COLUMNS, "h-[34px] bg-background text-xs font-medium text-subtle")}>
				{head("pid", "hidden md:flex")}
				{head("name")}
				<span className={WIDE}>App</span>
				{head("cpu")}
				{head("memory")}
				{head("threads", "hidden md:flex")}
				<span />
			</div>
			{processes.length === 0 ? (
				<p className="border-t border-border px-4 py-6 text-center text-xs text-subtle">
					No processes match
				</p>
			) : (
				<ul aria-label="Processes">
					{processes.map((process) => {
						const app = processApp(process, apps);
						return (
							<li
								key={process.id}
								className={cn(
									COLUMNS,
									"group min-h-[39.5px] border-t border-border py-1.5 hover:bg-secondary md:py-0",
								)}
							>
								<span className={cn(WIDE, "font-mono text-xs text-subtle")}>{process.pid}</span>
								<span className="flex min-w-0 flex-col gap-0.5">
									<span className="truncate text-[13px] font-medium" title={process.name}>
										{process.name}
									</span>
									{app ? (
										<span className="min-w-0 md:hidden">
											<AppLink app={app} onOpen={onOpenApp} />
										</span>
									) : null}
								</span>
								<span className={cn("min-w-0", WIDE)}>
									{app ? (
										<AppLink app={app} onOpen={onOpenApp} />
									) : (
										<span className="text-xs text-subtle">—</span>
									)}
								</span>
								<span className="font-mono text-xs text-muted-foreground">
									{process.cpu_percent.toFixed(1)}%
								</span>
								<span className="flex flex-wrap items-baseline gap-x-1.5 font-mono">
									<span className="text-xs text-muted-foreground">
										{compactBytes(process.mem_bytes)}
									</span>
									<span className="text-[11px] text-subtle">
										{memoryShare(process.mem_bytes, hostMemory)}
									</span>
								</span>
								<span className={cn(WIDE, "font-mono text-xs text-subtle")}>{process.threads}</span>
								<span className="flex justify-end gap-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
									{app && canRestart && app.source !== "process" && onRestart ? (
										<Tooltip>
											<TooltipTrigger asChild>
												<Button
													variant="outline"
													className="size-7 shrink-0 rounded-md bg-card p-0"
													aria-label={`Restart ${app.name}`}
													onClick={() => onRestart(app)}
												>
													<RotateCw className="size-3.5" />
												</Button>
											</TooltipTrigger>
											<TooltipContent className="border border-border bg-secondary text-xs text-foreground">
												Restart {app.name} ({appSourceLabel(app.source)})
											</TooltipContent>
										</Tooltip>
									) : null}
									{app && onOpenApp ? (
										<Button
											variant="ghost"
											className="size-7 shrink-0 rounded-md p-0"
											aria-label={`Open ${app.name}`}
											onClick={() => onOpenApp(app)}
										>
											<PanelRightOpen className="size-[15px]" />
										</Button>
									) : null}
								</span>
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
}

function AppLink({ app, onOpen }: { app: HostAppRecord; onOpen?: (app: HostAppRecord) => void }) {
	const Icon = SOURCE_ICON[app.source];
	return (
		<span className="flex min-w-0 items-center gap-1.5">
			<Icon className="size-3 shrink-0 text-subtle" aria-hidden />
			{onOpen ? (
				<button
					type="button"
					className="min-w-0 truncate rounded-sm text-left text-xs font-medium outline-none group-hover:text-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
					title={app.name}
					onClick={() => onOpen(app)}
				>
					{app.name}
				</button>
			) : (
				<span className="truncate text-xs font-medium">{app.name}</span>
			)}
		</span>
	);
}
