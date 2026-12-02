import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	CONNECTIVITY_REFRESH_MS,
	connectivityRefetchInterval,
	useConnectivityHistory,
} from "../use-connectivity-history";

const mocks = vi.hoisted(() => ({
	getList: vi.fn(),
}));

vi.mock("@/lib/pb", () => ({
	default: {
		collection: (name: string) => ({
			getList: (page: number, perPage: number, opts: unknown) =>
				mocks.getList(name, page, perPage, opts),
		}),
	},
}));

function createWrapper() {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
	};
}

function sample(timestamp: string, internetMs: number) {
	return {
		id: timestamp,
		server: "srv-1",
		timestamp,
		internet_ok: true,
		internet_ms: internetMs,
		dns_ok: true,
		dns_ms: 5,
		gateway_ok: true,
		gateway_ms: 1,
		gateway_method: "icmp",
		error: "",
	};
}

describe("useConnectivityHistory", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
		mocks.getList.mockReset();
		mocks.getList.mockResolvedValue({
			items: [sample("2026-12-02 11:59:00.000Z", 30), sample("2026-12-02 11:58:00.000Z", 20)],
		});
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("loads the last hour newest first and returns the samples oldest first", async () => {
		const { result } = renderHook(() => useConnectivityHistory("srv-1"), {
			wrapper: createWrapper(),
		});

		await waitFor(() => expect(result.current.data).toHaveLength(2));
		expect(result.current.data?.map((item) => item.internet_ms)).toEqual([20, 30]);
		expect(mocks.getList).toHaveBeenCalledTimes(1);
		expect(mocks.getList).toHaveBeenCalledWith("server_connectivity_raw", 1, 60, {
			filter: 'server = "srv-1" && timestamp >= "2026-12-02 11:00:00.000Z"',
			sort: "-timestamp",
		});
	});

	it("keeps the query key stable across renders while time moves", async () => {
		const { result, rerender } = renderHook(() => useConnectivityHistory("srv-1"), {
			wrapper: createWrapper(),
		});
		await waitFor(() => expect(result.current.data).toHaveLength(2));

		vi.setSystemTime(new Date("2026-12-02T12:05:00.000Z"));
		rerender();
		rerender();

		expect(mocks.getList).toHaveBeenCalledTimes(1);
	});

	it("does not query when disabled or without a server", async () => {
		const wrapper = createWrapper();
		renderHook(() => useConnectivityHistory("srv-1", false), { wrapper });
		renderHook(() => useConnectivityHistory(undefined), { wrapper });

		await Promise.resolve();
		expect(mocks.getList).not.toHaveBeenCalled();
	});

	it("sets its own retry and polling instead of inheriting the client defaults", async () => {
		const client = new QueryClient();
		const wrapper = ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={client}>{children}</QueryClientProvider>
		);

		const { result } = renderHook(() => useConnectivityHistory("srv-1"), { wrapper });
		await waitFor(() => expect(result.current.data).toHaveLength(2));

		const observer = client.getQueryCache().getAll()[0]?.observers[0];
		expect(observer?.options.retry).toBe(false);
		expect(observer?.options.refetchInterval).toBe(connectivityRefetchInterval);
		client.clear();
	});

	it("exposes the error without retrying when the read is forbidden", async () => {
		mocks.getList.mockRejectedValue(new Error("forbidden"));
		const { result } = renderHook(() => useConnectivityHistory("srv-1"), {
			wrapper: createWrapper(),
		});

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(mocks.getList).toHaveBeenCalledTimes(1);
	});
});

describe("connectivityRefetchInterval", () => {
	it("polls every minute while the query is healthy", () => {
		expect(connectivityRefetchInterval({ state: { error: null } })).toBe(CONNECTIVITY_REFRESH_MS);
		expect(CONNECTIVITY_REFRESH_MS).toBe(60_000);
	});

	it("stops polling once the query is in error", () => {
		expect(connectivityRefetchInterval({ state: { error: new Error("403") } })).toBe(false);
	});
});
