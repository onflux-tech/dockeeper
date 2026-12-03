import { useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useNavigate } from "react-router";
import { useHasCapability } from "@/hooks/use-permissions";
import { orderByPinned, usePinnedServers } from "@/hooks/use-pinned-servers";
import { useServers } from "@/hooks/use-servers";
import { SidebarContext } from "./sidebar-context";
import { DesktopSidebar, MobileSidebar } from "./sidebar";
import { Header } from "./header";
import { CommandMenu } from "./command-menu";
import { ResourceJobsHost } from "./resource-jobs-host";

const SIDEBAR_KEY = "dockeeper-sidebar-collapsed";

function readCollapsed(): boolean {
	try {
		return localStorage.getItem(SIDEBAR_KEY) === "true";
	} catch {
		return false;
	}
}

function persistCollapsed(value: boolean) {
	try {
		localStorage.setItem(SIDEBAR_KEY, String(value));
	} catch {
		return;
	}
}

function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target.tagName === "INPUT" ||
		target.tagName === "TEXTAREA" ||
		target.tagName === "SELECT" ||
		target.isContentEditable
	);
}

export default function AppLayout() {
	const [collapsed, setCollapsedState] = useState(readCollapsed);
	const [mobileOpen, setMobileOpen] = useState(false);
	const canViewServers = useHasCapability("servers.view");
	const { data: servers } = useServers(canViewServers);
	const { pinned } = usePinnedServers();
	const navigate = useNavigate();
	const shortcutServers = useMemo(
		() => (canViewServers ? orderByPinned(servers ?? [], pinned).slice(0, 3) : []),
		[canViewServers, servers, pinned],
	);

	const setCollapsed = useCallback((value: boolean) => {
		setCollapsedState(value);
		persistCollapsed(value);
	}, []);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key !== "[" || event.metaKey || event.ctrlKey || event.altKey) return;
			if (isTypingTarget(event.target)) return;
			setCollapsedState((prev) => {
				const next = !prev;
				persistCollapsed(next);
				return next;
			});
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);

	useEffect(() => {
		if (!canViewServers) return;
		function onKeyDown(event: KeyboardEvent) {
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			if (isTypingTarget(event.target)) return;
			const index = Number(event.key) - 1;
			if (!Number.isInteger(index) || index < 0 || index > 2) return;
			const target = shortcutServers[index];
			if (!target) return;
			navigate(`/servers/${target.id}`);
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [canViewServers, shortcutServers, navigate]);

	return (
		<SidebarContext.Provider value={{ collapsed, setCollapsed, mobileOpen, setMobileOpen }}>
			<div className="flex h-screen overflow-hidden bg-background">
				<DesktopSidebar />
				<MobileSidebar />

				<div className="flex flex-1 flex-col overflow-hidden">
					<Header />
					<main tabIndex={-1} className="flex-1 overflow-y-auto p-4 outline-none sm:p-6 lg:p-8">
						<Outlet />
					</main>
				</div>
			</div>

			<CommandMenu />
			<ResourceJobsHost />
		</SidebarContext.Provider>
	);
}
