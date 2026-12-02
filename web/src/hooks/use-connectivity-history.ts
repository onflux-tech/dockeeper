import { useQuery } from "@tanstack/react-query";
import pb from "@/lib/pb";
import type { ServerConnectivityRawRecord } from "@/types/pocketbase";

export const CONNECTIVITY_REFRESH_MS = 60_000;
const WINDOW_MS = 60 * 60 * 1000;
const SAMPLE_LIMIT = 60;

export function connectivityRefetchInterval(query: { state: { error: unknown } }): number | false {
	return query.state.error ? false : CONNECTIVITY_REFRESH_MS;
}

export function useConnectivityHistory(serverId: string | undefined, enabled = true) {
	return useQuery<ServerConnectivityRawRecord[]>({
		queryKey: ["connectivity-history", serverId],
		queryFn: async () => {
			const cutoff = new Date(Date.now() - WINDOW_MS).toISOString().replace("T", " ");
			const result = await pb.collection("server_connectivity_raw").getList(1, SAMPLE_LIMIT, {
				filter: `server = "${serverId}" && timestamp >= "${cutoff}"`,
				sort: "-timestamp",
			});
			return (result.items as unknown as ServerConnectivityRawRecord[]).slice().reverse();
		},
		enabled: enabled && !!serverId,
		retry: false,
		refetchInterval: connectivityRefetchInterval,
	});
}
