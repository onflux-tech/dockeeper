import { keepPreviousData, useQuery } from "@tanstack/react-query";
import pb from "@/lib/pb";
import { useIsSuperuser } from "@/hooks/use-permissions";
import {
	mapHostAppMetricRecord,
	rangeHours,
	type AppMetricPoint,
	type AppMetricRange,
} from "@/lib/apps";
import type { HostAppMetricRecord } from "@/types/pocketbase";

const PAGE_SIZE = 500;
const MAX_PAGES_LONG_RANGE = 4;

function escapeFilterValue(value: string): string {
	return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

function cutoffTimestamp(hours: number): string {
	return new Date(Date.now() - hours * 3600 * 1000).toISOString().replace("T", " ");
}

export function useHostAppMetrics(
	serverId: string | undefined,
	source: string | undefined,
	appName: string | undefined,
	range: AppMetricRange,
	enabled = true,
) {
	const isSuperuser = useIsSuperuser();
	const active = enabled && isSuperuser && !!serverId && !!source && !!appName;

	const query = useQuery<{ points: AppMetricPoint[]; truncated: boolean }>({
		queryKey: ["host-app-metrics", serverId, source, appName, range],
		queryFn: async () => {
			const hours = rangeHours(range);
			const cutoff = cutoffTimestamp(hours);
			const filter = [
				`server = "${escapeFilterValue(serverId!)}"`,
				`source = "${escapeFilterValue(source!)}"`,
				`app = "${escapeFilterValue(appName!)}"`,
				`timestamp >= "${cutoff}"`,
			].join(" && ");

			const maxPages = range === "1h" ? 1 : MAX_PAGES_LONG_RANGE;
			const collected: HostAppMetricRecord[] = [];
			let totalPages = 1;

			for (let page = 1; page <= maxPages; page++) {
				const res = await pb
					.collection("host_app_metrics_raw")
					.getList<HostAppMetricRecord>(page, PAGE_SIZE, {
						filter,
						sort: "-timestamp",
						fields: "timestamp,cpu_percent,mem_bytes,restarts",
					});
				collected.push(...res.items);
				totalPages = res.totalPages;
				if (page >= res.totalPages || res.items.length < PAGE_SIZE) {
					break;
				}
			}

			return {
				points: collected.slice().reverse().map(mapHostAppMetricRecord),
				truncated: totalPages > maxPages,
			};
		},
		enabled: active,
		refetchInterval: 15_000,
		placeholderData: keepPreviousData,
	});

	return {
		points: query.data?.points ?? ([] as AppMetricPoint[]),
		truncated: query.data?.truncated ?? false,
		isRestricted: !isSuperuser,
		isLoading: active && query.isLoading,
		isPending: active && query.isPending,
		isError: active && query.isError,
		refetch: query.refetch,
	};
}
