import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import {
	bucketHostAppMetrics,
	computeRestartDeltas,
	totalRestartDeltas,
	type AppMetricPoint,
} from "@/lib/apps";

const mockGetList = vi.fn();
let mockIsSuperuser = true;

vi.mock("@/lib/pb", () => ({
	default: {
		collection: () => ({
			getList: (...args: unknown[]) => mockGetList(...args),
		}),
	},
}));

vi.mock("@/hooks/use-permissions", () => ({
	useIsSuperuser: () => mockIsSuperuser,
}));

import { useHostAppMetrics } from "../use-host-app-metrics";

function createWrapper() {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: qc }, children);
}

describe("apps metrics helpers", () => {
	it("computes positive restart deltas and clamps counter resets", () => {
		const points: AppMetricPoint[] = [
			{ timestamp: "2026-12-01 10:00:00", cpu_percent: 1, mem_bytes: 100, restarts: 10 },
			{ timestamp: "2026-12-01 10:01:00", cpu_percent: 1, mem_bytes: 100, restarts: 12 },
			{ timestamp: "2026-12-01 10:02:00", cpu_percent: 1, mem_bytes: 100, restarts: 0 },
			{ timestamp: "2026-12-01 10:03:00", cpu_percent: 1, mem_bytes: 100, restarts: 3 },
		];
		expect(computeRestartDeltas(points)).toEqual([0, 2, 0, 3]);
		expect(totalRestartDeltas(points)).toBe(5);
	});

	it("buckets points into 48 time-aligned slots", () => {
		const now = new Date("2026-12-01T12:00:00Z").getTime();
		const points: AppMetricPoint[] = [
			{ timestamp: "2026-12-01T11:30:00Z", cpu_percent: 3.5, mem_bytes: 100_000_000, restarts: 1 },
			{ timestamp: "2026-12-01T11:59:00Z", cpu_percent: 1.2, mem_bytes: 50_000_000, restarts: 4 },
		];
		const cpu = bucketHostAppMetrics(points, "1h", "cpu", now);
		const restarts = bucketHostAppMetrics(points, "1h", "restarts", now);

		expect(cpu.buckets).toHaveLength(48);
		expect(cpu.buckets.filter((b) => b.hasData)).toHaveLength(2);
		expect(restarts.buckets.reduce((sum, b) => sum + b.value, 0)).toBe(3);
	});
});

describe("useHostAppMetrics", () => {
	beforeEach(() => {
		mockGetList.mockReset();
		mockIsSuperuser = true;
	});

	it("queries the samples for a dashboard user without superuser access", async () => {
		mockIsSuperuser = false;
		mockGetList.mockResolvedValue({
			page: 1,
			perPage: 500,
			totalItems: 1,
			totalPages: 1,
			items: [
				{ id: "a", timestamp: "2026-12-01 10:00:00", cpu_percent: 2, mem_bytes: 1024, restarts: 0 },
			],
		});
		const { result } = renderHook(
			() => useHostAppMetrics("srv1", "pm2", "webhook-relay", "24h", true),
			{ wrapper: createWrapper() },
		);

		await waitFor(() => expect(result.current.points.length).toBe(1));
		expect(mockGetList).toHaveBeenCalledTimes(1);
	});

	it("filters by server, source, app and bounds 24h pagination to 4 pages", async () => {
		mockGetList.mockImplementation((page: number) =>
			Promise.resolve({
				page,
				perPage: 500,
				totalItems: 3000,
				totalPages: 6,
				items: Array.from({ length: 500 }, (_, i) => ({
					id: `${page}-${i}`,
					timestamp: "2026-12-01 10:00:00",
					cpu_percent: 1.0,
					mem_bytes: 1024,
					restarts: 0,
				})),
			}),
		);

		const { result } = renderHook(
			() => useHostAppMetrics("srv1", "pm2", "webhook-relay", "24h", true),
			{ wrapper: createWrapper() },
		);

		await waitFor(() => expect(result.current.points.length).toBe(2000));
		expect(mockGetList).toHaveBeenCalledTimes(4);
		expect(result.current.truncated).toBe(true);
		const [, , options] = mockGetList.mock.calls[0];
		expect(options.filter).toContain('server = "srv1"');
		expect(options.filter).toContain('source = "pm2"');
		expect(options.filter).toContain('app = "webhook-relay"');
		expect(options.fields).toBe("timestamp,cpu_percent,mem_bytes,restarts");
	});
});
