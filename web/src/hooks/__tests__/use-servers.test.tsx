import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDeleteServer, useServers, useUpdateServer } from "../use-servers";

vi.mock("@/lib/api", () => ({
	getAccessToken: () => "tok123",
}));

function wrapper() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={client}>{children}</QueryClientProvider>
	);
}

describe("use-servers hooks", () => {
	const originalFetch = globalThis.fetch;

	beforeEach(() => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			new Response(JSON.stringify([{ id: "srv1", name: "fra-prod-01" }]), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
	});

	afterEach(() => {
		globalThis.fetch = originalFetch;
	});

	it("respects enabled flag on useServers", async () => {
		renderHook(() => useServers(false), { wrapper: wrapper() });
		expect(globalThis.fetch).not.toHaveBeenCalled();

		const { result } = renderHook(() => useServers(true), { wrapper: wrapper() });
		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(globalThis.fetch).toHaveBeenCalledWith(
			"/api/dk/servers",
			expect.objectContaining({ headers: { Authorization: "tok123" } }),
		);
	});

	it("sends PATCH to /api/dk/servers/:id in useUpdateServer", async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({ id: "srv1", name: "new", description: "d", view_scope: "both" }),
				{
					status: 200,
					headers: { "Content-Type": "application/json" },
				},
			),
		);
		const { result } = renderHook(() => useUpdateServer(), { wrapper: wrapper() });

		await act(async () => {
			await result.current.mutateAsync({
				id: "srv1",
				name: "new",
				description: "d",
				view_scope: "both",
			});
		});

		expect(globalThis.fetch).toHaveBeenCalledWith(
			"/api/dk/servers/srv1",
			expect.objectContaining({
				method: "PATCH",
				body: JSON.stringify({ name: "new", description: "d", view_scope: "both" }),
			}),
		);
	});

	it("sends DELETE to /api/dk/servers/:id in useDeleteServer", async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ status: "deleted" }), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
		const { result } = renderHook(() => useDeleteServer(), { wrapper: wrapper() });

		await act(async () => {
			await result.current.mutateAsync("srv1");
		});

		expect(globalThis.fetch).toHaveBeenCalledWith(
			"/api/dk/servers/srv1",
			expect.objectContaining({ method: "DELETE" }),
		);
	});
});
