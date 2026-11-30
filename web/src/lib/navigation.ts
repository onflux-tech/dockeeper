import { Bell, History, LayoutDashboard, Server, Settings } from "lucide-react";
import type { ComponentType } from "react";

export interface NavItem {
	label: string;
	href: string;
	icon: ComponentType<{ className?: string }>;
	/** If set, the user needs this capability to see the item. */
	capability?: string;
}

export const navigation: NavItem[] = [
	{ label: "Overview", href: "/", icon: LayoutDashboard },
	{ label: "Servers", href: "/servers", icon: Server, capability: "servers.view" },
	{ label: "Alerts", href: "/alerts", icon: Bell, capability: "alerts.view" },
	{ label: "Activity", href: "/events", icon: History, capability: "events.view" },
	{ label: "Settings", href: "/settings", icon: Settings, capability: "settings.view" },
];
