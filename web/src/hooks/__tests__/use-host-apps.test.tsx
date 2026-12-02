import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useHostApps } from "../use-host-inventory";

const mocks = vi.hoisted(() => ({
	useCollection: vi.fn(),
	useRealtime: vi.fn(),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (...args: unknown[]) => mocks.useCollection(...args),
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: (...args: unknown[]) => mocks.useRealtime(...args),
}));

function queryResult(overrides: Record<string, unknown>) {
	return {
		data: undefined,
		isLoading: false,
		isPending: false,
		isError: false,
		failureCount: 0,
		dataUpdatedAt: 0,
		refetch: vi.fn(),
		...overrides,
	};
}

describe("useHostApps", () => {
	beforeEach(() => {
		mocks.useCollection.mockReset();
		mocks.useRealtime.mockReset();
	});

	it("exposes the loaded items together with the server total", () => {
		mocks.useCollection.mockReturnValue(
			queryResult({ data: { items: [{ id: "a" }, { id: "b" }], totalItems: 250 } }),
		);

		const { result } = renderHook(() => useHostApps("srv-1"));

		expect(result.current.data).toHaveLength(2);
		expect(result.current.totalItems).toBe(250);
		expect(result.current.hasData).toBe(true);
	});

	it("reports no data when the read failed, instead of an empty inventory", () => {
		mocks.useCollection.mockReturnValue(queryResult({ data: undefined, isError: true }));

		const { result } = renderHook(() => useHostApps("srv-1"));

		expect(result.current.data).toEqual([]);
		expect(result.current.totalItems).toBe(0);
		expect(result.current.hasData).toBe(false);
	});

	it("counts an empty inventory as data", () => {
		mocks.useCollection.mockReturnValue(queryResult({ data: { items: [], totalItems: 0 } }));

		const { result } = renderHook(() => useHostApps("srv-1"));

		expect(result.current.hasData).toBe(true);
	});
});
