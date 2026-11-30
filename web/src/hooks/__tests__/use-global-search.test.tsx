import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useGlobalSearch } from "../use-global-search";

function createClient() {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapper(client: QueryClient) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
	};
}

function jsonResponse(body: unknown) {
	return { ok: true, json: async () => body };
}

describe("useGlobalSearch", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("scopes the search to the server and refetches", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(jsonResponse({ groups: [] }))
			.mockResolvedValueOnce(jsonResponse({ groups: [] }));
		vi.stubGlobal("fetch", fetchMock);
		const client = createClient();

		const { result } = renderHook(() => useGlobalSearch("postgres", "s1"), {
			wrapper: wrapper(client),
		});

		await waitFor(() => expect(result.current.debouncedQuery).toBe("postgres"));
		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		expect(String(fetchMock.mock.calls[0][0])).toContain(
			"/api/dk/search?q=postgres&limit=5&server=s1",
		);

		await result.current.refetch();
		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
	});

	it("changes the query key with the server", async () => {
		const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ groups: [] }));
		vi.stubGlobal("fetch", fetchMock);
		const client = createClient();

		const { rerender } = renderHook(
			({ server }: { server: string }) => useGlobalSearch("postgres", server),
			{ initialProps: { server: "s1" }, wrapper: wrapper(client) },
		);

		await waitFor(() => {
			expect(
				client
					.getQueryCache()
					.getAll()
					.some((query) => query.queryKey[2] === "s1"),
			).toBe(true);
		});

		rerender({ server: "s2" });

		await waitFor(() => {
			expect(
				client
					.getQueryCache()
					.getAll()
					.some((query) => query.queryKey[2] === "s2"),
			).toBe(true);
		});
	});

	it("does not fetch when disabled", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		const client = createClient();

		const { result } = renderHook(() => useGlobalSearch("postgres", undefined, false), {
			wrapper: wrapper(client),
		});

		await new Promise((resolve) => setTimeout(resolve, 650));
		expect(result.current.debouncedQuery).toBe("postgres");
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("surfaces the error", async () => {
		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
		const client = createClient();

		const { result } = renderHook(() => useGlobalSearch("postgres"), {
			wrapper: wrapper(client),
		});

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(result.current.error?.message).toBe("boom");
	});
});
