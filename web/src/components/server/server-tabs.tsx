import { useMemo } from "react";
import { useCollection } from "@/hooks/use-collection";
import { useContainerSummary } from "@/hooks/use-containers";
import { useHostAppSummary } from "@/hooks/use-host-inventory";
import { useBackupRecords } from "@/hooks/use-backups";
import { useProxyRoutes } from "@/hooks/use-proxies";
import { useCapabilities, useIsSuperuser } from "@/hooks/use-permissions";
import { eqFilter } from "@/lib/pocketbase-filters";
import { cn } from "@/lib/utils";
import type { ServerRecord } from "@/types/pocketbase";

const SERVER_TABS = [
	{ key: "overview", label: "Overview", capability: "" },
	{ key: "apps", label: "Apps", capability: "host.apps.view", count: "apps" },
	{ key: "containers", label: "Containers", capability: "containers.view", count: "containers" },
	{ key: "processes", label: "Processes", capability: "host.apps.view", count: "processes" },
	{ key: "network", label: "Network & proxy", capability: "proxies.view", count: "proxies" },
	{ key: "storage", label: "Storage", capability: "volumes.view" },
	{ key: "backups", label: "Backups", capability: "backups.view", count: "backups" },
] as const;

export type ServerTabKey = (typeof SERVER_TABS)[number]["key"];

interface ServerTabsProps {
	serverID: string;
	viewScope?: ServerRecord["view_scope"];
	active: ServerTabKey;
	onChange: (tab: ServerTabKey) => void;
}

function visibleByScope(key: ServerTabKey, viewScope: ServerRecord["view_scope"]): boolean {
	if (viewScope === "docker") return key !== "apps" && key !== "processes";
	if (viewScope === "server") return key !== "containers" && key !== "storage";
	return true;
}

export function ServerTabs({ serverID, viewScope = "auto", active, onChange }: ServerTabsProps) {
	const capabilities = useCapabilities();
	const isSuperuser = useIsSuperuser();

	const allowed = (capability: string) =>
		capability === "" || isSuperuser || capabilities.includes(capability);

	const showApps = allowed("host.apps.view") && visibleByScope("apps", viewScope);
	const showContainers = allowed("containers.view") && visibleByScope("containers", viewScope);
	const showProcesses = allowed("host.apps.view") && visibleByScope("processes", viewScope);
	const showNetwork = allowed("proxies.view") && visibleByScope("network", viewScope);
	const showBackups = allowed("backups.view") && visibleByScope("backups", viewScope);

	const appSummary = useHostAppSummary(showApps);
	const containerSummary = useContainerSummary(showContainers);
	const processes = useCollection("host_processes", {
		perPage: 1,
		filter: eqFilter("server", serverID),
		enabled: showProcesses && !!serverID,
	});
	const proxyRoutes = useProxyRoutes({
		server: serverID,
		perPage: 1,
		enabled: showNetwork && !!serverID,
	});
	const backupRecords = useBackupRecords(undefined, serverID, 15_000, showBackups && !!serverID);

	const counts = useMemo(
		() => ({
			apps: appSummary.data?.by_server?.[serverID] ?? 0,
			containers: containerSummary.data?.by_server?.[serverID] ?? 0,
			processes: processes.data?.totalItems ?? 0,
			proxies: proxyRoutes.data?.totalItems ?? 0,
			backups: backupRecords.data?.filter((record) => record.status === "failed").length ?? 0,
		}),
		[
			appSummary.data,
			containerSummary.data,
			processes.data,
			proxyRoutes.data,
			backupRecords.data,
			serverID,
		],
	);

	const tabs = SERVER_TABS.filter(
		(tab) => allowed(tab.capability) && visibleByScope(tab.key, viewScope),
	);

	return (
		<div className="flex items-center gap-0.5 overflow-x-auto border-b border-border">
			{tabs.map((tab) => {
				const selected = active === tab.key;
				const count = "count" in tab ? counts[tab.count] : undefined;
				const showCount = count !== undefined && count > 0;
				const failed = tab.key === "backups" && showCount;
				return (
					<button
						key={tab.key}
						type="button"
						onClick={() => onChange(tab.key)}
						className={cn(
							"flex h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[13px] leading-[normal]",
							selected
								? "-mb-px border-b-2 border-primary font-semibold text-foreground"
								: "font-medium text-muted-foreground hover:text-foreground",
						)}
					>
						{tab.label}
						{showCount ? (
							<span
								className={cn(
									"rounded-[8px] px-1.5 py-px font-mono text-[11px] leading-[normal] font-semibold",
									failed
										? "bg-destructive/15 text-destructive"
										: "bg-secondary text-muted-foreground",
								)}
							>
								{count}
							</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
}
