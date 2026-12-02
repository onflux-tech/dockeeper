import { useQuery } from "@tanstack/react-query";
import { getAccessToken } from "@/lib/api";
import { useCollection } from "@/hooks/use-collection";
import { useRealtime } from "@/hooks/use-realtime";
import { eqFilter } from "@/lib/pocketbase-filters";
import type { HostAppRecord, HostProcessRecord } from "@/types/pocketbase";

export interface HostAppSummary {
	total: number;
	by_server: Record<string, number>;
}

export function useHostAppSummary(enabled = true) {
	return useQuery<HostAppSummary>({
		queryKey: ["host-app-summary"],
		queryFn: async () => {
			const token = getAccessToken();
			const res = await fetch("/api/dk/host-apps/summary", {
				headers: token ? { Authorization: token } : {},
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || res.statusText);
			}
			return res.json();
		},
		enabled,
	});
}

export function useHostApps(serverID: string | undefined, enabled = true) {
	const active = enabled && !!serverID;
	useRealtime("host_apps", undefined, active);
	const query = useCollection("host_apps", {
		filter: eqFilter("server", serverID),
		sort: "name",
		perPage: 200,
		enabled: active,
	});
	return {
		data: query.data?.items ?? ([] as HostAppRecord[]),
		totalItems: query.data?.totalItems ?? 0,
		hasData: query.data !== undefined,
		isLoading: query.isLoading,
		isPending: query.isPending,
		isError: query.isError,
		failureCount: query.failureCount,
		dataUpdatedAt: query.dataUpdatedAt,
		refetch: query.refetch,
	};
}

export function useHostProcesses(serverID: string | undefined, enabled = true) {
	const active = enabled && !!serverID;
	useRealtime("host_processes", undefined, active);
	const query = useCollection("host_processes", {
		filter: eqFilter("server", serverID),
		sort: "-cpu_percent",
		perPage: 50,
		enabled: active,
	});
	return {
		data: query.data?.items ?? ([] as HostProcessRecord[]),
		isLoading: query.isLoading,
		isPending: query.isPending,
		isError: query.isError,
		failureCount: query.failureCount,
		dataUpdatedAt: query.dataUpdatedAt,
		refetch: query.refetch,
	};
}
