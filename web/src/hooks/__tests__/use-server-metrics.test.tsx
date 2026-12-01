import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useServerMetrics } from "../use-server-metrics";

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

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("useServerMetrics", () => {
	beforeEach(() => {
		mocks.getList.mockReset();
		mocks.getList.mockResolvedValue({
			items: [
				{
					timestamp: "2026-11-30 10:00:00.000Z",
					cpu_percent: 12,
					mem_percent: 48,
					mem_used: 1024,
					mem_total: 2048,
					load_1m: 0.5,
					load_5m: 0.4,
					load_15m: 0.3,
					disk_used: 500,
					disk_total: 1000,
					net_rx: 100,
					net_tx: 50,
				},
			],
		});
	});

	it("maps raw, hourly fallback, and daily metrics collections in chronological order", async () => {
		const { result, rerender } = renderHook(
			({ range }: { range: "1h" | "24h" | "7d" }) => useServerMetrics("srv-1", range, true),
			{ initialProps: { range: "1h" }, wrapper },
		);

		await waitFor(() => expect(result.current.data).toHaveLength(1));
		expect(mocks.getList).toHaveBeenCalledWith(
			"server_metrics_raw",
			1,
			500,
			expect.objectContaining({ sort: "-timestamp" }),
		);
		expect(result.current.data?.[0]).toMatchObject({
			mem_used: 1024,
			mem_total: 2048,
			load_1m: 0.5,
			load_5m: 0.4,
			load_15m: 0.3,
			disk_io_read: 0,
			partitions: [],
			temperatures: [],
		});

		mocks.getList.mockResolvedValueOnce({ items: [] });
		rerender({ range: "24h" });
		await waitFor(() =>
			expect(mocks.getList).toHaveBeenCalledWith(
				"server_metrics_hourly",
				1,
				500,
				expect.objectContaining({ sort: "-timestamp" }),
			),
		);

		rerender({ range: "7d" });
		await waitFor(() =>
			expect(mocks.getList).toHaveBeenCalledWith(
				"server_metrics_daily",
				1,
				500,
				expect.objectContaining({ sort: "-timestamp" }),
			),
		);
	});

	it("prefers raw samples in chronological order for 24h when available", async () => {
		mocks.getList.mockResolvedValueOnce({
			items: [
				{
					timestamp: "2026-11-30 12:00:00.000Z",
					cpu_percent: 25,
					mem_percent: 52,
					disk_used: 500,
					disk_total: 1000,
					net_rx: 200,
					net_tx: 80,
					disk_io_read: 400,
					disk_io_write: 100,
				},
				{
					timestamp: "2026-11-30 10:00:00.000Z",
					cpu_percent: 12,
					mem_percent: 48,
					disk_used: 500,
					disk_total: 1000,
					net_rx: 100,
					net_tx: 50,
					disk_io_read: 200,
					disk_io_write: 50,
				},
			],
		});

		const { result } = renderHook(() => useServerMetrics("srv-1", "24h", true), { wrapper });

		await waitFor(() => expect(result.current.data).toHaveLength(2));
		expect(mocks.getList).toHaveBeenCalledTimes(1);
		expect(mocks.getList).toHaveBeenCalledWith(
			"server_metrics_raw",
			1,
			500,
			expect.objectContaining({ sort: "-timestamp" }),
		);
		expect(result.current.data?.map((point) => point.timestamp)).toEqual([
			"2026-11-30 10:00:00.000Z",
			"2026-11-30 12:00:00.000Z",
		]);
		expect(result.current.data?.[1]?.disk_io_read).toBe(400);
	});

	it("skips querying PocketBase when disabled or without serverId", () => {
		renderHook(() => useServerMetrics("srv-1", "1h", false), { wrapper });
		renderHook(() => useServerMetrics(undefined, "1h", true), { wrapper });
		expect(mocks.getList).not.toHaveBeenCalled();
	});
});
