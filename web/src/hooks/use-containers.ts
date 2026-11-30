import { useQuery } from "@tanstack/react-query";
import { getAccessToken } from "@/lib/api";

export interface ContainerSummary {
	total: number;
	running: number;
	stopped: number;
	by_server: Record<string, number>;
	server_by_container: Record<string, string>;
}

function authHeaders(): Record<string, string> {
	const token = getAccessToken();
	const h: Record<string, string> = {};
	if (token) h["Authorization"] = token;
	return h;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, init);
	if (!res.ok) {
		const body = await res.json().catch(() => ({ error: res.statusText }));
		throw new Error(body.error || res.statusText);
	}
	return res.json();
}

export function useContainerSummary(enabled = true, refetchInterval = 15_000) {
	return useQuery<ContainerSummary>({
		queryKey: ["container-summary"],
		queryFn: () => fetchJson("/api/dk/containers/summary", { headers: authHeaders() }),
		enabled,
		refetchInterval,
	});
}
