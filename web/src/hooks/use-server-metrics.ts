import { useQuery, keepPreviousData } from "@tanstack/react-query";
import pb from "@/lib/pb";
import type { CollectionName, DiskPartition, TemperatureSensor } from "@/types/pocketbase";

export type TimeRange = "1h" | "6h" | "24h" | "7d";

export interface MetricPoint {
	timestamp: string;
	cpu_percent: number;
	mem_percent: number;
	mem_used?: number;
	mem_total?: number;
	load_1m?: number;
	load_5m?: number;
	load_15m?: number;
	disk_used: number;
	disk_total: number;
	net_rx: number;
	net_tx: number;
	disk_io_read: number;
	disk_io_write: number;
	swap_used: number;
	swap_total: number;
	mem_available: number;
	partitions: DiskPartition[];
	temperatures: TemperatureSensor[];
}

interface RangeConfig {
	collection: CollectionName;
	hours: number;
}

const rangeMap: Record<TimeRange, RangeConfig> = {
	"1h": { collection: "server_metrics_raw", hours: 1 },
	"6h": { collection: "server_metrics_raw", hours: 6 },
	"24h": { collection: "server_metrics_hourly", hours: 24 },
	"7d": { collection: "server_metrics_daily", hours: 168 },
};

function cutoffTimestamp(hours: number): string {
	const d = new Date(Date.now() - hours * 3600 * 1000);
	return d.toISOString().replace("T", " ");
}

/**
 * Fetches server metrics for a given time range.
 * Automatically selects the best collection (raw / hourly / daily) based on range.
 * Uses `keepPreviousData` so charts don't flash when switching ranges.
 */
export function useServerMetrics(serverId: string | undefined, range: TimeRange, enabled = true) {
	const { collection, hours } = rangeMap[range];

	return useQuery<MetricPoint[]>({
		queryKey: ["server-metrics", serverId, range],
		queryFn: async () => {
			const cutoff = cutoffTimestamp(hours);
			const result = await pb.collection(collection).getList(1, 500, {
				filter: `server = "${serverId}" && timestamp >= "${cutoff}"`,
				sort: "timestamp",
			});
			return result.items.map((r) => ({
				timestamp: r.timestamp as string,
				cpu_percent: r.cpu_percent as number,
				mem_percent: r.mem_percent as number,
				mem_used: (r.mem_used as number) ?? 0,
				mem_total: (r.mem_total as number) ?? 0,
				load_1m: (r.load_1m as number) ?? 0,
				load_5m: (r.load_5m as number) ?? 0,
				load_15m: (r.load_15m as number) ?? 0,
				disk_used: r.disk_used as number,
				disk_total: r.disk_total as number,
				net_rx: r.net_rx as number,
				net_tx: r.net_tx as number,
				disk_io_read: (r.disk_io_read as number) ?? 0,
				disk_io_write: (r.disk_io_write as number) ?? 0,
				swap_used: (r.swap_used as number) ?? 0,
				swap_total: (r.swap_total as number) ?? 0,
				mem_available: (r.mem_available as number) ?? 0,
				partitions: (r.partitions as DiskPartition[]) ?? [],
				temperatures: (r.temperatures as TemperatureSensor[]) ?? [],
			}));
		},
		enabled: enabled && !!serverId,
		placeholderData: keepPreviousData,
	});
}
