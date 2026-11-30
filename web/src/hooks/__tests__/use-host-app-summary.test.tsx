import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useHostAppSummary } from "../use-host-inventory";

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

const SUMMARY = { total: 3, by_server: { s1: 2, s2: 1 } };

describe("useHostAppSummary", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("loads the summary", async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(SUMMARY));
		vi.stubGlobal("fetch", fetchMock);

		const { result } = renderHook(() => useHostAppSummary(), {
			wrapper: wrapper(createClient()),
		});

		await waitFor(() => expect(result.current.data).toEqual(SUMMARY));
		expect(String(fetchMock.mock.calls[0][0])).toBe("/api/dk/host-apps/summary");
	});

	it("does not fetch when disabled", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);

		const { result } = renderHook(() => useHostAppSummary(false), {
			wrapper: wrapper(createClient()),
		});

		await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
