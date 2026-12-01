import { Fragment } from "react";
import { Link, useLocation } from "react-router";
import { BookOpen, ChevronRight, Menu, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { useServerScope } from "@/hooks/use-server-scope";
import { useSidebar } from "./sidebar-context";
import { useCommandMenu } from "./use-command-menu";

type Crumb = { label: string; href?: string };

const ROUTE_LABELS: Record<string, string> = {
	"/containers": "Containers",
	"/images": "Images",
	"/apps": "Apps",
	"/compose": "Compose",
	"/backups": "Backups",
	"/health-checks": "Health checks",
	"/users": "Users",
	"/docs": "Docs",
};

const SETTINGS_TABS: Record<string, string> = {
	system: "System",
	retention: "Retention",
	blackout: "Blackout",
	profile: "Profile",
	about: "About",
	registry: "Registry",
	agents: "Agent versions",
};

const RESOURCE_LABELS: Record<string, string> = {
	networks: "Network & proxy",
	proxies: "Network & proxy",
	volumes: "Storage",
	compose: "Compose",
};

function breadcrumbFor(
	pathname: string,
	search: string,
	serverId?: string,
	serverName?: string,
): Crumb[] {
	if (pathname === "/") {
		return [{ label: "Fleet", href: "/" }, { label: "Overview" }];
	}

	if (pathname === "/servers" || pathname === "/servers/create") {
		return [{ label: "Fleet", href: "/" }, { label: "Servers" }];
	}

	if (pathname.startsWith("/servers/")) {
		const resource = pathname.split("/")[3];
		const resourceLabel = resource ? RESOURCE_LABELS[resource] : undefined;
		const server: Crumb = {
			label: serverName || "Server",
			href: serverId ? `/servers/${serverId}` : undefined,
		};

		if (resourceLabel) {
			return [{ label: "Servers", href: "/servers" }, server, { label: resourceLabel }];
		}

		return [{ label: "Servers", href: "/servers" }, { label: serverName || "Server" }];
	}

	if (pathname.startsWith("/alerts")) {
		return [{ label: "Fleet", href: "/" }, { label: "Alerts" }];
	}

	if (pathname.startsWith("/events") || pathname.startsWith("/audit-logs")) {
		return [{ label: "Fleet", href: "/" }, { label: "Activity" }];
	}

	if (pathname.startsWith("/settings")) {
		const tab = new URLSearchParams(search).get("tab");
		const label = tab ? SETTINGS_TABS[tab] : undefined;
		return label
			? [
					{ label: "Manager", href: "/settings" },
					{ label: "Settings", href: "/settings" },
					{ label },
				]
			: [{ label: "Manager", href: "/settings" }, { label: "Settings" }];
	}

	const first = `/${pathname.split("/")[1]}`;
	const label = ROUTE_LABELS[first];
	return label
		? [{ label: "Fleet", href: "/" }, { label }]
		: [{ label: "Fleet", href: "/" }, { label: "Overview" }];
}

function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
	return (
		<Breadcrumb className="hidden min-w-0 max-w-full overflow-hidden md:flex">
			<BreadcrumbList className="min-w-0 max-w-full flex-nowrap gap-2 overflow-hidden text-[13px]">
				{crumbs.map((crumb, index) => {
					const isLast = index === crumbs.length - 1;
					return (
						<Fragment key={`${crumb.label}-${index}`}>
							<BreadcrumbItem className={isLast ? "min-w-0 overflow-hidden" : "min-w-0 shrink-0"}>
								{isLast ? (
									<BreadcrumbPage className="block truncate font-medium">
										{crumb.label}
									</BreadcrumbPage>
								) : crumb.href ? (
									<BreadcrumbLink asChild className="truncate text-subtle hover:text-foreground">
										<Link to={crumb.href}>{crumb.label}</Link>
									</BreadcrumbLink>
								) : (
									<span className="truncate text-subtle">{crumb.label}</span>
								)}
							</BreadcrumbItem>
							{!isLast && (
								<BreadcrumbSeparator className="shrink-0 text-subtle">
									<ChevronRight />
								</BreadcrumbSeparator>
							)}
						</Fragment>
					);
				})}
			</BreadcrumbList>
		</Breadcrumb>
	);
}

export function Header() {
	const { setMobileOpen } = useSidebar();
	const { open: openCommand } = useCommandMenu();
	const location = useLocation();
	const { serverId, serverName } = useServerScope();
	const crumbs = breadcrumbFor(location.pathname, location.search, serverId, serverName);

	return (
		<header className="grid h-14 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border bg-background px-4 lg:px-8">
			<div className="flex min-w-0 max-w-full items-center gap-2 overflow-hidden">
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={() => setMobileOpen(true)}
					className="shrink-0 lg:hidden"
					aria-label="Open navigation"
				>
					<Menu className="h-5 w-5" />
				</Button>

				<Breadcrumbs crumbs={crumbs} />
			</div>

			<div className="flex items-center justify-center gap-2">
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={openCommand}
					className="md:hidden"
					aria-label="Open search"
				>
					<Search className="size-4" />
				</Button>
				<Button
					variant="outline"
					onClick={openCommand}
					className="hidden h-9 w-64 justify-start gap-2.5 bg-card px-3 text-subtle md:flex lg:w-80 xl:w-[440px]"
				>
					<Search className="size-4" />
					<span className="flex-1 truncate text-left text-[13px]">Search or run a command</span>
					<kbd className="rounded-sm border border-border bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
						Ctrl K
					</kbd>
				</Button>
			</div>

			<div className="flex items-center justify-end gap-4">
				<span className="hidden items-center gap-1.5 text-xs text-muted-foreground xl:flex">
					<span className="size-1.5 rounded-full bg-primary" />
					Live
				</span>
				<Button variant="ghost" size="icon-sm" asChild>
					<Link to="/docs" aria-label="Docs">
						<BookOpen className="size-[18px]" />
					</Link>
				</Button>
			</div>
		</header>
	);
}
