import { Link, useLocation, useNavigate } from "react-router";
import { ChevronsUpDown, LogOut, PanelLeft, PanelLeftClose, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { DockeeperLogo } from "@/components/dockeeper-logo";
import { navigation } from "@/lib/navigation";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServers } from "@/hooks/use-servers";
import { useAlertRules } from "@/hooks/use-alerts";
import { useAuthStore } from "@/stores/auth-store";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { useSidebar } from "./sidebar-context";
import type { NavItem } from "@/lib/navigation";

const COUNTER_CAPS: Record<string, number> = {
	"/servers": 500,
	"/alerts": 200,
};

function formatCounter(count: number, cap: number): string {
	return count >= cap ? `${cap}+` : String(count);
}

const FLEET_PREFIXES = [
	"/servers",
	"/containers",
	"/apps",
	"/images",
	"/health-checks",
	"/backups",
];

function isItemActive(href: string, pathname: string): boolean {
	if (href === "/") return pathname === "/";
	if (href === "/servers") {
		return FLEET_PREFIXES.some(
			(prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
		);
	}
	if (href === "/events") {
		return pathname.startsWith("/events") || pathname.startsWith("/audit-logs");
	}
	return pathname === href || pathname.startsWith(`${href}/`);
}

function NavItemLink({
	item,
	isActive,
	collapsed,
	onNavigate,
	count,
}: {
	item: NavItem;
	isActive: boolean;
	collapsed: boolean;
	onNavigate?: () => void;
	count?: number;
}) {
	const hasAccess = useHasCapability(item.capability ?? "");
	if (item.capability && !hasAccess) return null;

	const cap = COUNTER_CAPS[item.href] ?? 500;
	const counter = count !== undefined && count > 0;
	const alertTone = item.href === "/alerts";

	const link = (
		<Link
			to={item.href}
			onClick={onNavigate}
			aria-label={collapsed ? item.label : undefined}
			className={cn(
				"relative flex items-center rounded-lg transition-colors",
				collapsed ? "h-10 w-10 justify-center" : "h-9 gap-2 px-2.5",
				isActive
					? "bg-secondary font-semibold text-foreground"
					: "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
			)}
		>
			<item.icon className={cn("size-[18px] shrink-0", isActive && "text-primary")} />
			{!collapsed && <span className="flex-1 text-sm">{item.label}</span>}
			{counter && !collapsed && (
				<span
					className={cn(
						"flex h-5 items-center rounded-[10px] px-[7px] font-mono text-xs font-semibold",
						alertTone ? "bg-destructive/15 text-destructive" : "bg-secondary text-muted-foreground",
					)}
				>
					{formatCounter(count, cap)}
				</span>
			)}
			{counter && collapsed && alertTone && (
				<span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 font-mono text-[10px] leading-none font-bold text-background">
					{formatCounter(count, cap)}
				</span>
			)}
		</Link>
	);

	if (collapsed) {
		return (
			<Tooltip>
				<TooltipTrigger asChild>{link}</TooltipTrigger>
				<TooltipContent side="right">{item.label}</TooltipContent>
			</Tooltip>
		);
	}

	return link;
}

function NavContent({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
	const { pathname } = useLocation();
	const canSeeServers = useHasCapability("servers.view");
	const canSeeAlerts = useHasCapability("alerts.view");
	const { data: servers } = useServers(canSeeServers);
	const { data: alertRules } = useAlertRules(undefined, canSeeAlerts);
	const firingCount = alertRules?.filter((rule) => rule.state === "firing").length ?? 0;
	const counts: Record<string, number> = {
		"/servers": servers?.length ?? 0,
		"/alerts": firingCount,
	};

	return (
		<nav className={cn("flex w-full flex-col gap-0.5", collapsed && "items-center")}>
			{navigation.map((item) => (
				<NavItemLink
					key={item.href}
					item={item}
					isActive={isItemActive(item.href, pathname)}
					collapsed={collapsed}
					onNavigate={onNavigate}
					count={counts[item.href]}
				/>
			))}
		</nav>
	);
}

function SidebarHeader({ collapsed }: { collapsed: boolean }) {
	return (
		<div className={cn("flex items-center", collapsed ? "justify-center" : "gap-2.5 px-2")}>
			<DockeeperLogo size={28} />
			{!collapsed && <span className="text-lg font-semibold text-foreground">dockeeper</span>}
		</div>
	);
}

function SidebarFooter({
	collapsed,
	collapsible = true,
	onNavigate,
}: {
	collapsed: boolean;
	collapsible?: boolean;
	onNavigate?: () => void;
}) {
	const { setCollapsed } = useSidebar();
	const { admin, logout } = useAuthStore();
	const navigate = useNavigate();
	const initials = admin?.email ? admin.email.substring(0, 2).toUpperCase() : "DK";
	const role = admin?.groups?.[0] ?? (admin?.is_superuser ? "Administrator" : "Member");

	return (
		<div className={cn("mt-auto flex flex-col gap-1", collapsed && "items-center")}>
			{collapsible && (
				<button
					type="button"
					onClick={() => setCollapsed(!collapsed)}
					aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
					className={cn(
						"flex items-center rounded-md text-subtle transition-colors hover:bg-secondary/60 hover:text-foreground",
						collapsed ? "h-10 w-10 justify-center" : "h-8 w-full gap-2.5 px-2.5 text-[13px]",
					)}
				>
					{collapsed ? (
						<PanelLeft className="size-4" />
					) : (
						<>
							<PanelLeftClose className="size-4" />
							<span className="flex-1 text-left">Collapse</span>
							<kbd className="rounded-sm border border-border bg-secondary px-[5px] font-mono text-[11px] text-muted-foreground">
								[
							</kbd>
						</>
					)}
				</button>
			)}
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<button
						type="button"
						className={cn(
							"flex items-center rounded-lg transition-colors hover:bg-secondary/60",
							collapsed
								? "h-10 w-10 justify-center"
								: "w-full gap-2.5 border border-border p-2 text-left",
						)}
					>
						<Avatar className="h-7 w-7">
							<AvatarFallback className="text-[11px] font-semibold">{initials}</AvatarFallback>
						</Avatar>
						{!collapsed && (
							<>
								<span className="min-w-0 flex-1">
									<span className="block truncate text-[13px] font-medium text-foreground">
										{admin?.email}
									</span>
									<span className="block truncate text-[11px] text-subtle">{role}</span>
								</span>
								<ChevronsUpDown className="size-3.5 text-subtle" />
							</>
						)}
					</button>
				</DropdownMenuTrigger>
				<DropdownMenuContent side="top" align={collapsed ? "center" : "start"} className="w-56">
					<DropdownMenuItem
						onClick={() => {
							navigate("/settings?tab=profile");
							onNavigate?.();
						}}
					>
						<User className="mr-2 h-4 w-4" />
						Profile
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem onClick={() => void logout()}>
						<LogOut className="mr-2 h-4 w-4" />
						Logout
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}

/** Desktop sidebar. Hidden on mobile. */
export function DesktopSidebar() {
	const { collapsed } = useSidebar();

	return (
		<aside
			className={cn(
				"hidden h-screen shrink-0 flex-col gap-7 border-r border-sidebar-border bg-card transition-all duration-300 lg:flex",
				collapsed ? "w-16 items-center px-0 py-5" : "w-60 px-3 py-5",
			)}
		>
			<SidebarHeader collapsed={collapsed} />
			<NavContent collapsed={collapsed} />
			<SidebarFooter collapsed={collapsed} />
		</aside>
	);
}

/** Mobile sidebar in a Sheet. */
export function MobileSidebar() {
	const { mobileOpen, setMobileOpen } = useSidebar();

	return (
		<Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
			<SheetContent side="left" className="flex w-64 flex-col gap-7 bg-card px-3 py-5">
				<SheetHeader className="flex flex-row items-center gap-2.5 px-2">
					<DockeeperLogo size={28} />
					<SheetTitle className="text-lg font-semibold text-foreground">dockeeper</SheetTitle>
					<SheetDescription className="sr-only">Main navigation</SheetDescription>
				</SheetHeader>
				<NavContent collapsed={false} onNavigate={() => setMobileOpen(false)} />
				<SidebarFooter
					collapsed={false}
					collapsible={false}
					onNavigate={() => setMobileOpen(false)}
				/>
			</SheetContent>
		</Sheet>
	);
}
