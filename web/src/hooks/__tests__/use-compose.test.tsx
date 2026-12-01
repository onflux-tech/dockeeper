import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { invalidateCollectionQueries } from "@/lib/query-invalidation";
import queryClientSingleton from "@/lib/query-client";
import {
	useComposeStacks,
	useComposeStack,
	useImportStacks,
	useValidateCompose,
	streamComposeOp,
} from "../use-compose";

const toastMock = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: toastMock,
}));

function createClient() {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapper(client: QueryClient) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
	};
}

function jsonResponse(body: unknown, status = 200) {
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: "OK",
		json: async () => body,
	};
}

describe("use-compose", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("invalidates compose queries on compose_stacks collection event", () => {
		const client = createClient();
		const spy = vi.spyOn(client, "invalidateQueries");
		invalidateCollectionQueries(client, "compose_stacks");
		expect(spy).toHaveBeenCalledWith({ queryKey: ["collection", "compose_stacks"] });
		expect(spy).toHaveBeenCalledWith({ queryKey: ["compose"] });
	});

	it("loads compose stacks and handles null JSON array", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				jsonResponse([
					{
						id: "st1",
						server: "s1",
						name: "api",
						status: "running",
						source: "managed",
						services_count: 3,
						deployed_at: "2026-12-01T10:00:00Z",
						created: "2026-11-30T10:00:00Z",
					},
				]),
			)
			.mockResolvedValueOnce(jsonResponse(null));
		vi.stubGlobal("fetch", fetchMock);

		const client = createClient();
		const { result } = renderHook(() => useComposeStacks("s1"), {
			wrapper: wrapper(client),
		});

		await waitFor(() => expect(result.current.data).toHaveLength(1));
		expect(String(fetchMock.mock.calls[0][0])).toBe("/api/dk/compose?server_id=s1");

		const { result: nullResult } = renderHook(() => useComposeStacks(), {
			wrapper: wrapper(createClient()),
		});
		await waitFor(() => expect(nullResult.current.isSuccess).toBe(true));
		expect(nullResult.current.data).toEqual([]);
	});

	it("loads single compose stack detail and skips when id is undefined", async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(
			jsonResponse({
				id: "st1",
				server: "s1",
				name: "api",
				yaml_content: "services:\n  web:\n    image: nginx\n",
				status: "running",
				source: "managed",
				services_count: 1,
				deployed_at: "",
				created: "",
				updated: "",
			}),
		);
		vi.stubGlobal("fetch", fetchMock);

		const { result: disabled } = renderHook(() => useComposeStack(undefined), {
			wrapper: wrapper(createClient()),
		});
		await waitFor(() => expect(disabled.current.fetchStatus).toBe("idle"));
		expect(fetchMock).not.toHaveBeenCalled();

		const { result } = renderHook(() => useComposeStack("st1"), {
			wrapper: wrapper(createClient()),
		});
		await waitFor(() => expect(result.current.data?.id).toBe("st1"));
		expect(String(fetchMock.mock.calls[0][0])).toBe("/api/dk/compose/st1");
	});

	it("normalizes import results including null Go slices and empty results", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				jsonResponse({
					imported: [
						{ id: "st1", name: "api", status: "imported", services_count: 2, services: null },
					],
					results: [
						{ id: "st1", name: "api", status: "imported", services_count: 2, services: null },
						{
							id: "st2",
							name: "billing",
							status: "skipped",
							services_count: 1,
							services: ["web"],
						},
						{
							name: "broken",
							status: "failed",
							services_count: 1,
							services: ["worker"],
							error: "compose config failed",
						},
					],
				}),
			)
			.mockResolvedValueOnce(jsonResponse({ imported: null, results: null }))
			.mockResolvedValueOnce(jsonResponse({ imported: [], results: [] }));
		vi.stubGlobal("fetch", fetchMock);

		const { result } = renderHook(() => useImportStacks(), {
			wrapper: wrapper(createClient()),
		});

		let res1: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
		await act(async () => {
			res1 = await result.current.mutateAsync("s1");
		});
		expect(res1?.results).toHaveLength(3);
		expect(res1?.results?.[0].services).toEqual([]);
		expect(toastMock.success).toHaveBeenCalledWith("Imported 1 · Skipped 1 · Failed 1");

		let res2: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
		await act(async () => {
			res2 = await result.current.mutateAsync("s1");
		});
		expect(res2?.imported).toEqual([]);
		expect(res2?.results).toEqual([]);
		expect(toastMock.info).toHaveBeenCalledWith("No compose stacks found on host");

		let res3: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
		await act(async () => {
			res3 = await result.current.mutateAsync("s1");
		});
		expect(res3?.results).toEqual([]);
	});

	it("normalizes null validation errors array", async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ valid: true, errors: null }));
		vi.stubGlobal("fetch", fetchMock);

		const { result } = renderHook(() => useValidateCompose(), {
			wrapper: wrapper(createClient()),
		});

		let valRes: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
		await act(async () => {
			valRes = await result.current.mutateAsync("services:\n  web:\n    image: nginx");
		});
		expect(valRes?.valid).toBe(true);
		expect(valRes?.errors).toEqual([]);
	});

	it("invalidates compose and containers queries when streamComposeOp completes across split chunks", async () => {
		const encoder = new TextEncoder();
		const stream = new ReadableStream({
			start(controller) {
				controller.enqueue(encoder.encode("event: output\n"));
				controller.enqueue(encoder.encode('data: {"line":"done"}\n\n'));
				controller.enqueue(encoder.encode("event: done\n"));
				controller.enqueue(encoder.encode('data: {"exit_code":0}\n\n'));
				controller.close();
			},
		});
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce({
				ok: true,
				status: 200,
				body: stream,
			}),
		);
		const invalidateSpy = vi.spyOn(queryClientSingleton, "invalidateQueries");
		const events: unknown[] = [];
		await streamComposeOp("st1", "up", (ev) => events.push(ev));
		expect(events).toEqual([{ line: "done" }, { done: true, exit_code: 0 }]);
		expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["compose"] });
		expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["collection", "containers"] });
	});

	it("shows error toast when validation request fails", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce({
				ok: false,
				status: 500,
				statusText: "Internal Server Error",
				json: async () => ({ error: "validator offline" }),
			}),
		);
		const { result } = renderHook(() => useValidateCompose(), {
			wrapper: wrapper(createClient()),
		});
		await expect(
			act(async () => {
				await result.current.mutateAsync("services:\n  web:\n    image: nginx");
			}),
		).rejects.toThrow("validator offline");
		expect(toastMock.error).toHaveBeenCalledWith("Validation failed: validator offline");
	});
});
