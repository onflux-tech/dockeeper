import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
	Archive,
	Container,
	Globe,
	HardDrive,
	LayoutDashboard,
	LayoutGrid,
	Layers,
	Loader2,
	Network,
	Rocket,
	Server,
	X,
} from "lucide-react";
import {
	CommandDialog,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command";
import { QueryState } from "@/components/ui/query-state";
import { Button } from "@/components/ui/button";
import { navigation } from "@/lib/navigation";
import { serverResourcePath, serverScopedHref } from "@/lib/server-routes";
import { hasCapability, useHasCapability } from "@/hooks/use-permissions";
import { useGlobalSearch } from "@/hooks/use-global-search";
import { useServerScope } from "@/hooks/use-server-scope";
import { useServers } from "@/hooks/use-servers";
import type { ComponentType } from "react";

const SERVER_ONLY_GROUPS = new Set([
	"networks",
	"volumes",
	"compose_stacks",
	"traefik_routes",
	"proxy_routes",
]);

const typeIcons: Record<string, ComponentType<{ className?: string }>> = {
	servers: Server,
	containers: Container,
	host_apps: LayoutGrid,
	images: Layers,
	volumes: HardDrive,
	networks: Network,
	compose_stacks: Rocket,
	traefik_routes: Globe,
	proxy_routes: Globe,
};

const goToItems: {
	label: string;
	icon: ComponentType<{ className?: string }>;
	href: (serverId: string) => string;
	capability: string;
}[] = [
	{
		label: "Overview",
		icon: LayoutDashboard,
		href: (id) => `/servers/${id}`,
		capability: "servers.view",
	},
	{
		label: "Apps",
		icon: LayoutGrid,
		href: (id) => `/apps?server=${encodeURIComponent(id)}`,
		capability: "host.apps.view",
	},
	{
		label: "Containers",
		icon: Container,
		href: (id) => `/containers?server=${encodeURIComponent(id)}`,
		capability: "containers.view",
	},
	{
		label: "Networks",
		icon: Network,
		href: (id) => serverResourcePath(id, "networks"),
		capability: "networks.view",
	},
	{
		label: "Proxies",
		icon: Globe,
		href: (id) => serverResourcePath(id, "proxies"),
		capability: "proxies.view",
	},
	{
		label: "Volumes",
		icon: HardDrive,
		href: (id) => serverResourcePath(id, "volumes"),
		capability: "volumes.view",
	},
	{
		label: "Compose",
		icon: Rocket,
		href: (id) => serverResourcePath(id, "compose"),
		capability: "compose.view",
	},
	{
		label: "Backups",
		icon: Archive,
		href: (id) => `/backups?server=${encodeURIComponent(id)}`,
		capability: "backups.view",
	},
];

function ScopeChip({ name, onClear }: { name: string; onClear: () => void }) {
	return (
		<span className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-border bg-secondary px-2 text-xs text-foreground">
			<Server className="size-3.5 text-muted-foreground" />
			<span className="max-w-40 truncate">{name}</span>
			<button
				type="button"
				onClick={onClear}
				aria-label="Clear scope"
				className="text-muted-foreground transition-colors hover:text-foreground"
			>
				<X className="size-3.5" />
			</button>
		</span>
	);
}

function Hint({ kbd, label }: { kbd: string; label: string }) {
	return (
		<span className="flex items-center gap-1.5">
			<kbd className="rounded-sm border border-border bg-secondary px-[5px] font-mono text-[11px] text-muted-foreground">
				{kbd}
			</kbd>
			<span>{label}</span>
		</span>
	);
}

function Footer({
	hasScope,
	hasResults,
	resultCount,
	scopeName,
}: {
	hasScope: boolean;
	hasResults: boolean;
	resultCount: number;
	scopeName?: string;
}) {
	return (
		<div className="flex h-[38px] shrink-0 items-center gap-3.5 border-t border-border bg-background px-4 text-[11px] text-subtle">
			<Hint kbd="↑↓" label="navigate" />
			<Hint kbd="↵" label={hasResults ? "open" : "run"} />
			{hasScope && !hasResults && <Hint kbd="⌫" label="clear scope" />}
			{hasScope && hasResults && (
				<span className="hidden sm:flex">
					<Hint kbd="Tab" label="search all servers" />
				</span>
			)}
			<span className="flex-1" />
			<span className="hidden truncate sm:inline">
				{hasResults
					? `${resultCount} results ${scopeName ? `in ${scopeName}` : "on all servers"}`
					: "Type to search containers, apps, volumes and routes"}
			</span>
		</div>
	);
}

export function CommandMenu() {
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [scope, setScope] = useState<string | null>(null);
	const navigate = useNavigate();
	const { serverId: routeServerId, serverName } = useServerScope();
	const canSearch = useHasCapability("containers.view");
	const canSeeServers = useHasCapability("servers.view");
	const { data: servers } = useServers(canSeeServers);
	const { results, isLoading, isError, error, debouncedQuery, refetch } = useGlobalSearch(
		open ? search : "",
		scope ?? undefined,
		canSearch,
	);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				if (!open) setScope(routeServerId ?? null);
				setOpen((prev) => !prev);
			}
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [open, routeServerId]);

	const handleOpenChange = useCallback((value: boolean) => {
		setOpen(value);
		if (!value) setSearch("");
	}, []);

	const runCommand = useCallback(
		(href: string) => {
			setOpen(false);
			navigate(serverScopedHref(href));
		},
		[navigate],
	);

	const hasSearch = search.trim().length >= 2;
	const isWaiting = hasSearch && (isLoading || debouncedQuery !== search.trim());
	const groups = results.filter(
		(group) => group.items.length > 0 && (scope !== null || !SERVER_ONLY_GROUPS.has(group.type)),
	);
	const hasResults = groups.length > 0;
	const resultCount = groups.reduce((sum, group) => sum + group.total, 0);
	const scopeName = scope
		? scope === routeServerId
			? serverName
			: servers?.find((server) => server.id === scope)?.name ||
				servers?.find((server) => server.id === scope)?.hostname
		: undefined;
	const scopeCopy = scope ? scopeName || "this server" : undefined;
	const scopeLabel = scopeName || "Server";
	const goTo = scope
		? goToItems
				.filter((item) => hasCapability(item.capability))
				.map((item) => ({ ...item, href: item.href(scope) }))
		: [];
	const otherServers = servers?.filter((server) => server.id !== scope) ?? [];
	const hasHiddenServerGroups =
		!scope && results.some((group) => group.items.length > 0 && SERVER_ONLY_GROUPS.has(group.type));
	const emptyDescription = hasHiddenServerGroups
		? "Open a server to search its networks, volumes, compose stacks and proxy routes."
		: search.trim()
			? `Nothing ${scope ? `in ${scopeCopy}` : "in any server"} matches "${search.trim()}". Try a container, app, volume or route name${scope ? ", or search every server" : ""}.`
			: undefined;

	return (
		<CommandDialog
			open={open}
			onOpenChange={handleOpenChange}
			shouldFilter={false}
			showCloseButton={false}
			className="top-[88px] translate-y-0 gap-0 p-0 sm:max-w-[640px]"
		>
			<CommandInput
				autoFocus
				placeholder="Search or run a command…"
				value={search}
				onValueChange={setSearch}
				onKeyDownCapture={(event) => {
					if (event.key === "Backspace" && search === "" && scope) {
						event.preventDefault();
						setScope(null);
					}
					if (event.key === "Tab" && scope && !event.shiftKey) {
						event.preventDefault();
						setScope(null);
					}
				}}
				leading={scope ? <ScopeChip name={scopeLabel} onClear={() => setScope(null)} /> : undefined}
				trailing={
					<kbd className="rounded-sm border border-border bg-secondary px-[5px] font-mono text-[11px] text-muted-foreground">
						Esc
					</kbd>
				}
			/>
			<CommandList className="max-h-[min(70vh,560px)]">
				{!hasSearch &&
					(scope ? (
						<>
							{goTo.length > 0 && (
								<CommandGroup heading={`Go to · ${scopeLabel}`}>
									{goTo.map((item) => (
										<CommandItem
											key={item.label}
											onSelect={() => runCommand(item.href)}
											className="h-12 gap-2.5 rounded-lg px-2.5 text-[13px]"
										>
											<item.icon className="size-[18px]" />
											<span className="flex-1">{item.label}</span>
											<span className="font-mono text-[11px] text-subtle">↵</span>
										</CommandItem>
									))}
								</CommandGroup>
							)}
							{canSeeServers && otherServers.length > 0 && (
								<CommandGroup heading="Switch server">
									{otherServers.map((server) => (
										<CommandItem
											key={server.id}
											value={`server-${server.id}`}
											onSelect={() => runCommand(`/servers/${server.id}`)}
											className="h-12 gap-2.5 rounded-lg px-2.5 text-[13px]"
										>
											<Server className="size-[18px]" />
											<span className="flex-1 truncate">{server.name || server.hostname}</span>
											<span className="truncate text-xs text-muted-foreground">
												{server.hostname}
											</span>
										</CommandItem>
									))}
								</CommandGroup>
							)}
						</>
					) : (
						<CommandGroup heading="Navigate">
							{navigation
								.filter((item) => !item.capability || hasCapability(item.capability))
								.map((item) => (
									<CommandItem
										key={item.href}
										onSelect={() => runCommand(item.href)}
										className="h-12 gap-2.5 rounded-lg px-2.5 text-[13px]"
									>
										<item.icon className="size-[18px]" />
										<span className="flex-1">{item.label}</span>
										<span className="font-mono text-[11px] text-subtle">↵</span>
									</CommandItem>
								))}
						</CommandGroup>
					))}

				{hasSearch && !canSearch && (
					<div className="p-6">
						<QueryState
							variant="error"
							title="Search unavailable"
							description="Your role needs containers.view to search."
						/>
					</div>
				)}

				{hasSearch && canSearch && isError && !hasResults && (
					<div className="p-6">
						<QueryState
							variant="error"
							title="Search failed"
							description={error?.message}
							onRetry={() => void refetch()}
							retrying={isLoading}
						/>
					</div>
				)}

				{hasSearch && canSearch && !isError && isWaiting && !hasResults && (
					<div
						className="flex flex-col items-center justify-center gap-2.5 py-10 text-center"
						role="status"
						aria-live="polite"
					>
						<Loader2 className="size-5 animate-spin text-muted-foreground" />
						<p className="text-sm font-semibold">Searching...</p>
						<p className="text-xs text-muted-foreground">
							Containers, apps, volumes and routes{" "}
							{scope ? `in ${scopeCopy}` : "across all servers"}
						</p>
					</div>
				)}

				{hasSearch && canSearch && !isError && !isWaiting && !hasResults && (
					<div className="p-6">
						<QueryState
							variant="empty"
							title="No results found."
							description={emptyDescription}
							action={
								<div className="flex items-center gap-2">
									{scope && (
										<Button variant="secondary" type="button" onClick={() => setScope(null)}>
											<Server />
											Search all servers
										</Button>
									)}
									<Button variant="ghost" type="button" onClick={() => setSearch("")}>
										Clear
									</Button>
								</div>
							}
						/>
					</div>
				)}

				{hasSearch &&
					canSearch &&
					groups.map((group) => {
						const Icon = typeIcons[group.type] ?? Server;
						return (
							<div key={group.type} role="group" aria-label={group.label} className="px-1.5">
								<div className="flex items-center justify-between px-1 pt-2 pb-1">
									<span className="text-[11px] font-semibold tracking-[0.8px] text-subtle uppercase">
										{group.label}
									</span>
									<span className="font-mono text-[11px] text-subtle">{group.total}</span>
								</div>
								{group.items.map((item) => (
									<CommandItem
										key={item.id}
										value={`${group.type}-${item.id}`}
										onSelect={() => runCommand(item.href)}
										className="h-12 gap-2.5 rounded-lg px-2.5 text-[13px]"
									>
										<Icon className="size-[18px]" />
										<span className="flex-1 truncate">{item.name}</span>
										{item.subtitle && (
											<span className="truncate text-xs text-muted-foreground">
												{item.subtitle}
											</span>
										)}
										<span className="font-mono text-[11px] text-subtle">↵</span>
									</CommandItem>
								))}
								{group.total > group.items.length && (
									<CommandItem
										onSelect={() => runCommand(group.viewAllHref)}
										className="h-10 rounded-lg px-2.5 text-[13px] text-muted-foreground"
									>
										View all {group.total}
									</CommandItem>
								)}
							</div>
						);
					})}
			</CommandList>
			<Footer
				hasScope={scope !== null}
				hasResults={hasResults}
				resultCount={resultCount}
				scopeName={scopeCopy}
			/>
		</CommandDialog>
	);
}
