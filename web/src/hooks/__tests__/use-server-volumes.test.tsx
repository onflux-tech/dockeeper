import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useServerVolumes } from "../use-volumes";

const mocks = vi.hoisted(() => ({
	getFullList: vi.fn(),
}));

vi.mock("@/lib/pb", () => ({
	default: { collection: () => ({ getFullList: mocks.getFullList }) },
}));

describe("useServerVolumes", () => {
	it("reads every volume of the server instead of one page", async () => {
		mocks.getFullList.mockResolvedValue([{ id: "v1" }]);
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

		const { result } = renderHook(() => useServerVolumes("s1"), {
			wrapper: ({ children }: { children: ReactNode }) => (
				<QueryClientProvider client={client}>{children}</QueryClientProvider>
			),
		});

		await waitFor(() => expect(result.current.data).toEqual([{ id: "v1" }]));
		expect(mocks.getFullList).toHaveBeenCalledWith({ filter: "server = 's1'", sort: "name" });
		expect(client.getQueryCache().findAll({ queryKey: ["collection", "volumes"] })).toHaveLength(1);
	});
});
