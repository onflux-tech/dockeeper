import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { ServerRecord } from "@/types/pocketbase";
import { useAgentUpdate, useAgentUpdatePlan, useAgentVersions } from "../use-settings";

function makeWrapper(client?: QueryClient) {
	const qc = client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={qc}>{children}</QueryClientProvider>
	);
}

const wrapper = makeWrapper();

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

	it("fails when the SSE stream drops before a terminal event", async () => {
		globalThis.fetch = vi
			.fn()
			.mockResolvedValue(
				sseResponse([{ event: "progress", data: { step: "downloading", source: "release" } }]),
			);

		const { result } = renderHook(() => useAgentUpdate(), { wrapper });

		await act(async () => {
			result.current.mutate("srv1");
		});

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(result.current.state.step).toBe("error");
		expect(result.current.state.error).toContain("ended before completion");
	});

	it("invalidates server and agent version queries after completion", async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const invalidate = vi.spyOn(client, "invalidateQueries");
		globalThis.fetch = vi
			.fn()
			.mockResolvedValue(
				sseResponse([{ event: "complete", data: { step: "done", source: "release" } }]),
			);

		const { result } = renderHook(() => useAgentUpdate(), { wrapper: makeWrapper(client) });

		await act(async () => {
			await result.current.mutateAsync("srv1");
		});

		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["servers"] });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["agent-versions"] });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["agent-update-plan"] });
	});
});

describe("useAgentUpdatePlan & useAgentVersions", () => {
	it("loads plan for a single server when enabled", async () => {
		globalThis.fetch = vi.fn().mockResolvedValue(
			jsonResponse({
				source: "release",
				from_version: "0.10.0",
				to_version: "0.11.0",
				available: true,
				agent_runtime: "host",
			}),
		);

		const { result } = renderHook(() => useAgentUpdatePlan("srv1", true), { wrapper });
		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(result.current.data?.to_version).toBe("0.11.0");
	});

	it("queries dev builds as well as release versions across servers", async () => {
		const fetchMock = vi.fn().mockImplementation(async (url: string) => {
			if (url.endsWith("/srv2")) {
				return jsonResponse({
					source: "release",
					from_version: "dev",
					to_version: "0.11.0",
					available: true,
					agent_runtime: "host",
				});
			}
			return jsonResponse({
				source: "release",
				from_version: "0.10.0",
				to_version: "0.11.0",
				available: true,
				agent_runtime: "host",
			});
		});
		globalThis.fetch = fetchMock;

		const servers = [
			{
				id: "srv1",
				name: "prod",
				os: "linux",
				arch: "amd64",
				agent_version: "0.10.0",
				last_seen: "2026-11-30T10:00:00Z",
			},
			{
				id: "srv2",
				name: "local",
				os: "windows",
				arch: "amd64",
				agent_version: "dev",
				last_seen: "2026-11-30T10:00:00Z",
			},
		] as ServerRecord[];

		const { result } = renderHook(() => useAgentVersions(servers), { wrapper });
		await waitFor(() => expect(result.current.isSuccess).toBe(true));

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(result.current.data).toEqual([
			{
				serverID: "srv1",
				name: "prod",
				platform: "linux/amd64",
				fromVersion: "0.10.0",
				toVersion: "0.11.0",
				source: "release",
				available: true,
				error: "",
				lastSeen: "2026-11-30T10:00:00Z",
			},
			{
				serverID: "srv2",
				name: "local",
				platform: "windows/amd64",
				fromVersion: "dev",
				toVersion: "0.11.0",
				source: "release",
				available: true,
				error: "",
				lastSeen: "2026-11-30T10:00:00Z",
			},
		]);
	});
});
