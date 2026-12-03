import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useServerContainers, useServerDisk, useServerInventory } from "../use-server-resources";
import { invalidateCollectionQueries } from "@/lib/query-invalidation";

function createClient() {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapper(client: QueryClient) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
	};
}

function stubFetch(body: unknown, ok = true) {
	const fetchMock = vi
		.fn()
		.mockResolvedValue({ ok, statusText: "Forbidden", json: async () => body });
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
}

describe("server resource hooks", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("reads containers, inventory and disk from the capability routes", async () => {
		const client = createClient();
		const containers = stubFetch({ items: [{ id: "c1" }] });
		const list = renderHook(() => useServerContainers("s1"), { wrapper: wrapper(client) });
		await waitFor(() => expect(list.result.current.data).toEqual([{ id: "c1" }]));
		expect(String(containers.mock.calls[0]?.[0])).toBe("/api/dk/servers/s1/containers");

		const inventory = stubFetch({ apps: [{ id: "a1" }], processes: [{ id: "p1" }] });
		const host = renderHook(() => useServerInventory("s1"), { wrapper: wrapper(client) });
		await waitFor(() => expect(host.result.current.data?.processes).toEqual([{ id: "p1" }]));
		expect(String(inventory.mock.calls[0]?.[0])).toBe("/api/dk/servers/s1/inventory");

		const disk = stubFetch({ partitions: [], sampled_at: "", io: [] });
		const usage = renderHook(() => useServerDisk("s1"), { wrapper: wrapper(client) });
		await waitFor(() => expect(usage.result.current.data?.io).toEqual([]));
		expect(String(disk.mock.calls[0]?.[0])).toBe("/api/dk/servers/s1/disk");
	});

	it("surfaces the manager error and stays idle without a server", async () => {
		const client = createClient();
		stubFetch({ error: "permission denied" }, false);
		const denied = renderHook(() => useServerContainers("s1"), { wrapper: wrapper(client) });
		await waitFor(() => expect(denied.result.current.error?.message).toBe("permission denied"));

		const idle = renderHook(() => useServerDisk(""), { wrapper: wrapper(client) });
		expect(idle.result.current.fetchStatus).toBe("idle");
	});

	it("is invalidated by realtime changes of the underlying collections", () => {
		const client = createClient();
		const spy = vi.spyOn(client, "invalidateQueries");
		const keys = (name: Parameters<typeof invalidateCollectionQueries>[1]) => {
			spy.mockClear();
			invalidateCollectionQueries(client, name);
			return spy.mock.calls.map((call) => call[0]?.queryKey?.[0]);
		};

		expect(keys("containers")).toContain("server-containers");
		expect(keys("host_apps")).toContain("server-inventory");
		expect(keys("host_processes")).toContain("server-inventory");
		expect(keys("images")).toContain("images-list");
	});
});
