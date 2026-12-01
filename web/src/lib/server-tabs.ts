import type { ServerRecord } from "@/types/pocketbase";

export const SERVER_TAB_DEFINITIONS = [
	{ key: "overview", label: "Overview", capability: "" },
	{ key: "apps", label: "Apps", capability: "host.apps.view", count: "apps" },
	{ key: "containers", label: "Containers", capability: "containers.view", count: "containers" },
	{ key: "processes", label: "Processes", capability: "host.apps.view", count: "processes" },
	{ key: "network", label: "Network & proxy", capability: "proxies.view", count: "proxies" },
	{ key: "storage", label: "Storage", capability: "volumes.view" },
	{ key: "backups", label: "Backups", capability: "backups.view", count: "backups" },
] as const;

export type ServerTabKey = (typeof SERVER_TAB_DEFINITIONS)[number]["key"];

export function isServerTabAllowed(
	capability: string,
	capabilities: string[],
	isSuperuser: boolean,
): boolean {
	if (capability === "" || isSuperuser) return true;
	if (capabilities.includes(capability)) return true;
	if (capability.endsWith(".view")) {
		const manage = capability.replace(/\.view$/, ".manage");
		return capabilities.includes(manage);
	}
	return false;
}

export function isServerTabVisibleByScope(
	key: ServerTabKey,
	viewScope: ServerRecord["view_scope"] = "auto",
	hostOnly = false,
): boolean {
	if (viewScope === "docker") return key !== "apps" && key !== "processes";
	if (viewScope === "server" || (viewScope === "auto" && hostOnly)) {
		return key !== "containers" && key !== "storage";
	}
	return true;
}

export function getVisibleServerTabs(
	capabilities: string[],
	isSuperuser: boolean,
	viewScope: ServerRecord["view_scope"] = "auto",
	hostOnly = false,
) {
	return SERVER_TAB_DEFINITIONS.filter(
		(tab) =>
			isServerTabAllowed(tab.capability, capabilities, isSuperuser) &&
			isServerTabVisibleByScope(tab.key, viewScope, hostOnly),
	);
}
