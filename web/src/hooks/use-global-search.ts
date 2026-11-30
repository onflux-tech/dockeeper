import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAccessToken } from "@/lib/api";

export interface SearchResultItem {
	id: string;
	name: string;
	subtitle: string;
	href: string;
}

export interface SearchResultGroup {
	type: string;
	label: string;
	total: number;
	viewAllHref: string;
	items: SearchResultItem[];
}

interface SearchResponse {
	query: string;
	groups: SearchResultGroup[];
}

function authHeaders(): Record<string, string> {
	const token = getAccessToken();
	const h: Record<string, string> = {};
	if (token) h["Authorization"] = token;
	return h;
}

export function useGlobalSearch(query: string, server?: string, enabled = true) {
	const [debouncedQuery, setDebouncedQuery] = useState("");
	const abortRef = useRef<AbortController | undefined>(undefined);

	useEffect(() => {
		const trimmed = query.trim();
		const timer = setTimeout(
			() => setDebouncedQuery(trimmed.length >= 2 ? trimmed : ""),
			trimmed.length >= 2 ? 500 : 0,
		);
		return () => clearTimeout(timer);
	}, [query]);

	const result = useQuery<SearchResponse>({
		queryKey: ["global-search", debouncedQuery, server ?? ""],
		queryFn: async () => {
			if (abortRef.current) abortRef.current.abort();
			const controller = new AbortController();
			abortRef.current = controller;

			const params = new URLSearchParams({ q: debouncedQuery, limit: "5" });
			if (server) params.set("server", server);

			const res = await fetch(`/api/dk/search?${params.toString()}`, {
				headers: authHeaders(),
				signal: controller.signal,
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || res.statusText);
			}
			return res.json();
		},
		enabled: enabled && debouncedQuery.length >= 2,
		staleTime: 30_000,
	});

	return {
		results: result.data?.groups ?? [],
		isLoading: result.isFetching,
		isError: result.isError,
		error: result.error,
		debouncedQuery,
		refetch: result.refetch,
	};
}
