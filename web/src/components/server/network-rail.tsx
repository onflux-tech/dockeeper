import { useMemo } from "react";
import { useServerNetworks } from "@/hooks/use-networks";
import { useHasCapability } from "@/hooks/use-permissions";
import { useRealtime } from "@/hooks/use-realtime";
import { listeningPorts } from "@/lib/listening-ports";
import { failedEmpty, isFirstLoad } from "@/lib/query-state";
import type { HostAppRecord, ServerContainer } from "@/types/pocketbase";
import { DockerNetworksPanel } from "./docker-networks-panel";
import { ListeningPortsPanel } from "./listening-ports-panel";

export interface PortsState {
	pending: boolean;
	failed: boolean;
	containersFailed?: boolean;
	retry?: () => void;
}

export function NetworkRail({
	serverId,
	serverName,
	containers,
	containersKnown,
	hostApps,
	portsState,
	isOffline,
}: {
	serverId: string;
	serverName: string;
	containers: ServerContainer[];
	containersKnown: boolean;
	hostApps: HostAppRecord[];
	portsState: PortsState;
	isOffline: boolean;
}) {
	const canViewNetworks = useHasCapability("networks.view");
	const canManageNetworks = useHasCapability("networks.manage");
	const canViewContainers = useHasCapability("containers.view");
	const canViewHost = useHasCapability("host.apps.view");
	const networks = useServerNetworks(serverId, canViewNetworks);
	useRealtime("networks", undefined, canViewNetworks);

	const ports = useMemo(
		() => listeningPorts(containersKnown ? containers : [], canViewHost ? hostApps : []),
		[containersKnown, containers, canViewHost, hostApps],
	);
	const containersReason = !canViewContainers
		? "Missing containers.view"
		: containersKnown
			? undefined
			: portsState.containersFailed
				? "Couldn't load containers"
				: "Loading containers";

	return (
		<aside aria-label="Networks and ports" className="flex w-full shrink-0 flex-col gap-4 xl:w-80">
			{canViewNetworks ? (
				<DockerNetworksPanel
					serverId={serverId}
					serverName={serverName}
					networks={networks.data ?? []}
					containers={containersKnown ? containers : null}
					canManage={canManageNetworks && !isOffline}
					isPending={isFirstLoad(networks)}
					isError={failedEmpty(networks)}
					onRetry={() => void networks.refetch()}
					containersReason={containersReason}
					onRetryContainers={portsState.containersFailed ? portsState.retry : undefined}
				/>
			) : null}
			{canViewContainers || canViewHost ? (
				<ListeningPortsPanel
					ports={ports}
					containersKnown={canViewContainers}
					hostKnown={canViewHost}
					isPending={portsState.pending}
					failed={portsState.failed}
					onRetry={portsState.retry}
				/>
			) : null}
		</aside>
	);
}
