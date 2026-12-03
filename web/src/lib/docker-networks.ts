import { asRecord, byContainerName, parseJson } from "@/lib/container-view";
import type { NetworkRecord, ServerContainer } from "@/types/pocketbase";

type DockerNetworkLike = {
	name?: string | null;
};

const PROTECTED_DOCKER_NETWORKS = new Set(["bridge", "host", "none"]);

export type NetworkFlag = "internal" | "built-in";

export function isProtectedDockerNetwork(network: DockerNetworkLike): boolean {
	const name = network.name?.trim().toLowerCase();
	return !!name && PROTECTED_DOCKER_NETWORKS.has(name);
}

export function isOnNetwork(container: ServerContainer, network: string): boolean {
	const networks = asRecord(parseJson(container.networks));
	return !!networks && Object.hasOwn(networks, network);
}

export function containersOnNetwork(
	containers: ServerContainer[],
	network: string,
): ServerContainer[] {
	return containers.filter((container) => isOnNetwork(container, network)).sort(byContainerName);
}

export function sortNetworks(
	networks: NetworkRecord[],
	containers: ServerContainer[] | null,
): NetworkRecord[] {
	const members = (network: NetworkRecord) =>
		containers ? containersOnNetwork(containers, network.name).length : 0;
	return [...networks].sort((a, b) => members(b) - members(a) || a.name.localeCompare(b.name));
}

export function networkFlags(network: NetworkRecord): NetworkFlag[] {
	const flags: NetworkFlag[] = [];
	if (network.internal) flags.push("internal");
	if (isProtectedDockerNetwork(network)) flags.push("built-in");
	return flags;
}

export function canConnectToNetwork(network: NetworkRecord): boolean {
	return network.name !== "host" && network.name !== "none";
}

export function networkSummary(network: NetworkRecord): string {
	return [network.driver, network.subnet].filter(Boolean).join(" · ");
}
