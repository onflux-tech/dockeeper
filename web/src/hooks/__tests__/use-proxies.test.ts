import { beforeEach, describe, expect, it, vi } from "vitest";
import { useProxyInstances, useProxyRoutes } from "../use-proxies";

const mocks = vi.hoisted(() => ({
	useQuery: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
	useQuery: (options: unknown) => mocks.useQuery(options),
}));

vi.mock("@/lib/api", () => ({
	getAccessToken: () => "",
}));

describe("proxy queries", () => {
	beforeEach(() => {
		mocks.useQuery.mockReset();
		mocks.useQuery.mockReturnValue({});
	});

	it("forwards the refetch interval to both queries", () => {
		useProxyInstances({ server: "srv-1", perPage: 100, refetchInterval: 60_000 });
		useProxyRoutes({ server: "srv-1", perPage: 100, refetchInterval: 60_000 });

		expect(mocks.useQuery).toHaveBeenCalledTimes(2);
		for (const [options] of mocks.useQuery.mock.calls) {
			expect(options.refetchInterval).toBe(60_000);
		}
	});

	it("does not poll by default so the other pages keep their behavior", () => {
		useProxyInstances({ server: "srv-1" });
		useProxyRoutes({ server: "srv-1" });

		for (const [options] of mocks.useQuery.mock.calls) {
			expect(options.refetchInterval).toBeUndefined();
		}
	});

	it("keeps the query key independent of the refetch interval", () => {
		useProxyInstances({ server: "srv-1", perPage: 100, refetchInterval: 60_000 });
		useProxyInstances({ server: "srv-1", perPage: 100 });

		const [first, second] = mocks.useQuery.mock.calls.map(([options]) => options.queryKey);
		expect(first).toEqual(second);
	});
});
