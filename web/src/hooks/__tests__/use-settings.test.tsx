import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useAgentUpdate } from "../use-settings";

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function sseResponse(events: { event: string; data: Record<string, unknown> }[]) {
	const payload = events
		.map((item) => `event: ${item.event}\ndata: ${JSON.stringify(item.data)}\n\n`)
		.join("");
	const bytes = new TextEncoder().encode(payload);
	let sent = false;
	return {
		ok: true,
		status: 200,
		headers: { get: () => "text/event-stream" },
		body: {
			getReader: () => ({
				read: () => {
					if (sent) return Promise.resolve({ done: true, value: undefined });
					sent = true;
					return Promise.resolve({ done: false, value: bytes });
				},
			}),
		},
		json: () => Promise.resolve({}),
	};
}

function jsonResponse(body: Record<string, unknown>) {
	return {
		ok: true,
		status: 200,
		headers: { get: () => "application/json" },
		body: null,
		json: () => Promise.resolve(body),
	};
}

describe("useAgentUpdate", () => {
	it("exposes the steps, the versions and the sizes of the update stream", async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			sseResponse([
				{
					event: "progress",
					data: {
						step: "resolved",
						source: "release",
						from_version: "v0.10.0",
						to_version: "v0.11.0",
					},
				},
				{
					event: "progress",
					data: { step: "downloading", source: "release", bytes: 25798208 },
				},
				{
					event: "progress",
					data: { step: "uploading", source: "release", chunk_bytes: 65536 },
				},
				{
					event: "complete",
					data: { step: "done", source: "release", version: "v0.11.0" },
				},
			]),
		);

		const { result } = renderHook(() => useAgentUpdate(), { wrapper });

		await act(async () => {
			result.current.mutate("srv1");
		});

		await waitFor(() => expect(result.current.state.step).toBe("done"));
		expect(result.current.state.source).toBe("release");
		expect(result.current.state.fromVersion).toBe("v0.10.0");
		expect(result.current.state.toVersion).toBe("v0.11.0");
		expect(result.current.state.bytes).toBe(25798208);
		expect(result.current.state.chunkBytes).toBe(65536);
		expect(result.current.state.error).toBe("");
	});

	it("keeps the reason of a failed update", async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			sseResponse([
				{ event: "progress", data: { step: "resolved", source: "release" } },
				{ event: "error", data: { message: "download failed" } },
			]),
		);

		const { result } = renderHook(() => useAgentUpdate(), { wrapper });

		await act(async () => {
			result.current.mutate("srv1");
		});

		await waitFor(() => expect(result.current.state.step).toBe("error"));
		expect(result.current.state.error).toBe("download failed");
	});

	it("reports an agent that is already up to date", async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			jsonResponse({
				source: "release",
				from_version: "v0.11.0",
				to_version: "v0.11.0",
				available: false,
			}),
		);

		const { result } = renderHook(() => useAgentUpdate(), { wrapper });

		await act(async () => {
			result.current.mutate("srv1");
		});

		await waitFor(() => expect(result.current.state.upToDate).toBe(true));
		expect(result.current.state.step).toBe("done");
		expect(result.current.state.toVersion).toBe("v0.11.0");
	});

	it("rejects when the manager refuses the update", async () => {
		globalThis.fetch = vi.fn().mockResolvedValue({
			ok: false,
			status: 502,
			headers: { get: () => "application/json" },
			json: () => Promise.resolve({ error: "no agent binary available for linux/amd64" }),
		});

		const { result } = renderHook(() => useAgentUpdate(), { wrapper });

		await act(async () => {
			result.current.mutate("srv1");
		});

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(result.current.error?.message).toBe("no agent binary available for linux/amd64");
	});
});
