import { useQuery } from "@tanstack/react-query";
import { dkRequest } from "@/lib/dk-request";
import type {
	DiskPartition,
	HostAppRecord,
	HostProcessRecord,
	ServerContainer,
} from "@/types/pocketbase";

export interface ServerInventory {
	apps: HostAppRecord[];
	processes: HostProcessRecord[];
}

export interface DiskRate {
	at: string;
	read_bytes_per_sec: number;
	write_bytes_per_sec: number;
}

export interface ServerDisk {
	partitions: DiskPartition[];
	sampled_at: string;
	io: DiskRate[];
}

function fetchResource<T>(serverID: string, resource: string) {
	return dkRequest<T>(`/api/dk/servers/${serverID}/${resource}`);
}

export function useServerContainers(serverID: string | undefined, enabled = true) {
	return useQuery({
		queryKey: ["server-containers", serverID],
		queryFn: async () =>
			(await fetchResource<{ items: ServerContainer[] }>(serverID ?? "", "containers")).items,
		enabled: enabled && !!serverID,
		refetchInterval: 30_000,
	});
}

export function useServerInventory(serverID: string | undefined, enabled = true) {
	return useQuery({
		queryKey: ["server-inventory", serverID],
		queryFn: () => fetchResource<ServerInventory>(serverID ?? "", "inventory"),
		enabled: enabled && !!serverID,
		refetchInterval: 15_000,
	});
}

export function useServerDisk(serverID: string | undefined, enabled = true) {
	return useQuery({
		queryKey: ["server-disk", serverID],
		queryFn: () => fetchResource<ServerDisk>(serverID ?? "", "disk"),
		enabled: enabled && !!serverID,
		refetchInterval: 30_000,
	});
}
