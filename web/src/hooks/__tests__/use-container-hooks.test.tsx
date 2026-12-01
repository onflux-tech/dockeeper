import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useContainerLogs } from "../use-container-logs";
import { useContainerMetrics } from "../use-container-metrics";
import { useRemoveTag } from "../use-tags";
import {
	aggregateContainerCascadePreviews,
	useContainerCascadePreviews,
	type ContainerCascadePreview,
} from "../use-cascade-preview";

const mockGetList = vi.fn();
const mockToastSuccess = vi.fn();

vi.mock("@/lib/pb", () => ({
	default: {
		collection: (name: string) => ({
			getList: (page: number, perPage: number, opts: unknown) =>
				mockGetList(name, page, perPage, opts),
		}),
	},
}));

vi.mock("@/lib/api", () => ({
	getAccessToken: () => "test-token",
}));

vi.mock("sonner", () => ({
	toast: {
		success: (...args: unknown[]) => mockToastSuccess(...args),
		error: vi.fn(),
	},
}));

function wrapper({ children }: { children: React.ReactNode }) {
	const qc = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("Task 2 container hooks", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("useContainerLogs appends since query param when provided", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
			ok: true,
			body: {
				getReader: () => ({
					read: async () => ({ done: true, value: undefined }),
				}),
			},
		} as unknown as Response);

		renderHook(() => useContainerLogs("c1", { follow: false, tail: 500, since: "15m" }));

		await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
		const calledUrl = fetchSpy.mock.calls[0][0] as string;
		expect(calledUrl).toContain("/api/dk/containers/c1/logs/stream?");
		expect(calledUrl).toContain("tail=500");
		expect(calledUrl).toContain("since=15m");
		fetchSpy.mockRestore();
	});

	it("useContainerMetrics queries right collection with sort -timestamp and reverses items", async () => {
		mockGetList.mockResolvedValue({
			items: [
				{
					timestamp: "2026-12-01 12:02:00",
					cpu_percent: 20,
					mem_used: 200,
					mem_limit: 1000,
					net_rx: 2,
					net_tx: 3,
					block_read: 4,
					block_write: 5,
					pids: 10,
				},
				{
					timestamp: "2026-12-01 12:01:00",
					cpu_percent: 10,
					mem_used: 100,
					mem_limit: 1000,
					net_rx: 1,
					net_tx: 2,
					block_read: 3,
					block_write: 4,
					pids: 8,
				},
			],
		});

		const { result } = renderHook(() => useContainerMetrics("c1", "7d"), { wrapper });
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(mockGetList).toHaveBeenCalledWith(
			"container_metrics_hourly",
			1,
			500,
			expect.objectContaining({ sort: "-timestamp" }),
		);
		expect(result.current.data?.[0].cpu_percent).toBe(10);
		expect(result.current.data?.[1].cpu_percent).toBe(20);
	});

	it("useRemoveTag suppresses default toast when silent is true", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
			ok: true,
			json: async () => ({}),
		} as unknown as Response);

		const { result } = renderHook(() => useRemoveTag({ silent: true }), { wrapper });
		await act(async () => {
			await result.current.mutateAsync("tag-1");
		});

		expect(mockToastSuccess).not.toHaveBeenCalled();
		fetchSpy.mockRestore();
	});

	it("aggregateContainerCascadePreviews sums counts and deduplicates volumes", () => {
		const p1: ContainerCascadePreview = {
			entity: { id: "c1", name: "c1", type: "container" },
			impact: {
				alert_rules: { deletable: 1, protected: 0 },
				volumes: {
					deletable: 1,
					protected: 0,
					items: [{ id: "v1", name: "data", eligible: true, reason: "" }],
				},
				notification_logs: { deletable: 2, protected: 0 },
				backup_policies: { deletable: 1, protected: 0 },
				terminal_sessions: { deletable: 3, protected: 0 },
				metrics_records: { deletable: 10, protected: 0 },
			},
		};
		const p2: ContainerCascadePreview = {
			entity: { id: "c2", name: "c2", type: "container" },
			impact: {
				alert_rules: { deletable: 2, protected: 1 },
				volumes: {
					deletable: 1,
					protected: 1,
					items: [
						{ id: "v1", name: "data", eligible: true, reason: "" },
						{ id: "v2", name: "shared", eligible: false, reason: "in use" },
					],
				},
				notification_logs: { deletable: 4, protected: 0 },
				backup_policies: { deletable: 0, protected: 1 },
				terminal_sessions: { deletable: 1, protected: 0 },
				metrics_records: { deletable: 20, protected: 0 },
			},
		};

		const agg = aggregateContainerCascadePreviews([p1, p2]);
		expect(agg.impact.alert_rules).toEqual({ deletable: 3, protected: 1 });
		expect(agg.impact.volumes.items).toHaveLength(2);
		expect(agg.impact.volumes.deletable).toBe(1);
		expect(agg.impact.volumes.protected).toBe(1);
		expect(agg.impact.metrics_records.deletable).toBe(30);
	});

	it("aggregateContainerCascadePreviews handles null volumes.items from Go nil slice", () => {
		const pNull = {
			entity: { id: "c1", name: "c1", type: "container" },
			impact: {
				alert_rules: { deletable: 0, protected: 0 },
				volumes: { deletable: 0, protected: 0, items: null as unknown as [] },
				notification_logs: { deletable: 0, protected: 0 },
				backup_policies: { deletable: 0, protected: 0 },
				terminal_sessions: { deletable: 0, protected: 0 },
				metrics_records: { deletable: 0, protected: 0 },
			},
		} satisfies ContainerCascadePreview;

		const agg = aggregateContainerCascadePreviews([pNull]);
		expect(agg.impact.volumes.items).toEqual([]);
		expect(agg.impact.volumes.deletable).toBe(0);
	});

	it("useContainerCascadePreviews exposes error when one preview fails", async () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({
					entity: { id: "c1", name: "c1", type: "container" },
					impact: {
						alert_rules: { deletable: 1, protected: 0 },
						volumes: { deletable: 0, protected: 0, items: [] },
						notification_logs: { deletable: 0, protected: 0 },
						backup_policies: { deletable: 0, protected: 0 },
						terminal_sessions: { deletable: 0, protected: 0 },
						metrics_records: { deletable: 0, protected: 0 },
					},
				}),
			} as unknown as Response)
			.mockResolvedValueOnce({
				ok: false,
				statusText: "Server Error",
				json: async () => ({ error: "boom" }),
			} as unknown as Response);

		const { result } = renderHook(() => useContainerCascadePreviews(["c1", "c2"], true), {
			wrapper,
		});
		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(result.current.data).toBeUndefined();
		fetchSpy.mockRestore();
	});
});
