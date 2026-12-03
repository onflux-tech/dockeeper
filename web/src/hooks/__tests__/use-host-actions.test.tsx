import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useHostAction } from "../use-host-actions";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api", () => ({ getAccessToken: () => "token" }));

describe("useHostAction", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("refreshes the server inventory after an action", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({ ok: true, json: async () => ({ output: "" }) }),
		);
		const client = new QueryClient();
		const invalidate = vi.spyOn(client, "invalidateQueries");
		const { result } = renderHook(() => useHostAction(), {
			wrapper: ({ children }: { children: ReactNode }) =>
				createElement(QueryClientProvider, { client }, children),
		});

		result.current.mutate({ serverID: "s1", source: "pm2", name: "api", action: "restart" });

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["server-inventory"] });
	});
});
