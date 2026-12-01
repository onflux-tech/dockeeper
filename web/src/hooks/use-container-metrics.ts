import { useQuery, keepPreviousData } from "@tanstack/react-query";
import pb from "@/lib/pb";
import type { CollectionName } from "@/types/pocketbase";

export type ContainerMetricRange = "1h" | "24h" | "7d" | "30d";

export interface ContainerMetricPoint {
	timestamp: string;
	cpu_percent: number;
	mem_used: number;
	mem_limit: number;
	net_rx: number;
	net_tx: number;
	block_read: number;
	block_write: number;
	pids: number;
}

const rangeConfig: Record<ContainerMetricRange, { collection: CollectionName; hours: number }> = {
	"1h": { collection: "container_metrics_raw", hours: 1 },
	"24h": { collection: "container_metrics_hourly", hours: 24 },
	"7d": { collection: "container_metrics_hourly", hours: 168 },
	"30d": { collection: "container_metrics_daily", hours: 720 },
};

function cutoffTimestamp(hours: number): string {
	const d = new Date(Date.now() - hours * 3600 * 1000);
	return d.toISOString().replace("T", " ");
}

function mapContainerMetricPoint(r: Record<string, unknown>): ContainerMetricPoint {
	return {
		timestamp: r.timestamp as string,
		cpu_percent: r.cpu_percent as number,
		mem_used: r.mem_used as number,
		mem_limit: r.mem_limit as number,
		net_rx: r.net_rx as number,
		net_tx: r.net_tx as number,
		block_read: r.block_read as number,
		block_write: r.block_write as number,
		pids: r.pids as number,
	};
}

export function useContainerMetrics(
	containerId: string | undefined,
	range: ContainerMetricRange = "1h",
) {
	const { collection, hours } = rangeConfig[range];

	return useQuery<ContainerMetricPoint[]>({
		queryKey: ["container-metrics", containerId, range],
		queryFn: async () => {
			const cutoff = cutoffTimestamp(hours);
			const filter = `container = "${containerId}" && timestamp >= "${cutoff}"`;
			const result = await pb.collection(collection).getList(1, 500, {
				filter,
				sort: "-timestamp",
			});
			if (range === "24h" && result.items.length === 0) {
				const rawResult = await pb.collection("container_metrics_raw").getList(1, 500, {
					filter,
					sort: "-timestamp",
				});
				return rawResult.items.map(mapContainerMetricPoint).reverse();
			}
			return result.items.map(mapContainerMetricPoint).reverse();
		},
		enabled: !!containerId,
		placeholderData: keepPreviousData,
		refetchInterval: 10_000,
	});
}
