import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentUpdateState, AgentVersionPlan } from "@/hooks/use-settings";
import { AgentUpdateQueueDialog } from "../agent-update-queue";

const mocks = vi.hoisted(() => ({
	stream: vi.fn(),
	fetch: vi.fn(),
}));

vi.mock("@/hooks/use-settings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/use-settings")>();
	return {
		...actual,
		streamAgentUpdate: (serverId: string, onState: (state: AgentUpdateState) => void) =>
			mocks.stream(serverId, onState),
	};
});

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const plan = (overrides: Partial<AgentVersionPlan> & { serverID: string }): AgentVersionPlan => ({
	name: `Server ${overrides.serverID}`,
	platform: "linux/amd64",
	fromVersion: "0.10.0",
	toVersion: "0.11.0",
	source: "release",
	available: true,
	error: "",
	...overrides,
});

function serverPayload(status: string) {
	return ["srv1", "srv2", "srv3"].map((id) => ({
		id,
		name: `Server ${id}`,
		status,
		os: "linux",
		arch: "amd64",
		agent_version: "0.11.0",
	}));
}

describe("AgentUpdateQueueDialog", () => {
	beforeEach(() => {
		mocks.stream.mockReset();
		mocks.fetch.mockReset();
		globalThis.fetch = mocks.fetch;
	});

	it("confirms the servers with their versions and updates them one at a time", async () => {
		const calls: string[] = [];
		let active = 0;
		let maxActive = 0;
		mocks.stream.mockImplementation(
			async (serverID: string, onState: (s: AgentUpdateState) => void) => {
				calls.push(serverID);
				active += 1;
				maxActive = Math.max(maxActive, active);
				await Promise.resolve();
				onState({
					step: "done",
					source: "release",
					fromVersion: "0.10.0",
					toVersion: "0.11.0",
					bytes: 0,
					chunkBytes: 0,
					error: "",
					upToDate: false,
					completedAt: 0,
				});
				active -= 1;
			},
		);
		let polls = 0;
		mocks.fetch.mockImplementation(async (url: string) => {
			if (url === "/api/dk/servers") {
				polls += 1;
				return {
					ok: true,
					json: async () => serverPayload(polls % 2 === 1 ? "offline" : "online"),
				};
			}
			return { ok: true, json: async () => ({}) };
		});

		vi.useFakeTimers();
		try {
			render(
				<AgentUpdateQueueDialog
					open
					onOpenChange={vi.fn()}
					plans={[plan({ serverID: "srv1" }), plan({ serverID: "srv2" })]}
				/>,
				{ wrapper },
			);

			expect(screen.getByText("Update 2 agents to 0.11.0?")).toBeInTheDocument();
			expect(screen.getAllByText("0.10.0")).toHaveLength(2);
			expect(screen.getAllByText("0.11.0")).toHaveLength(2);

			fireEvent.click(screen.getByRole("button", { name: /Update 2 agents/ }));

			await act(async () => {
				await vi.advanceTimersByTimeAsync(20000);
			});

			expect(calls).toEqual(["srv1", "srv2"]);
			expect(maxActive).toBe(1);
			expect(screen.getByText("2 of 2 agents updated")).toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});

	it("stops the queue when an agent does not come back and offers a retry", async () => {
		const calls: string[] = [];
		mocks.stream.mockImplementation(
			async (serverID: string, onState: (s: AgentUpdateState) => void) => {
				calls.push(serverID);
				onState({
					step: "done",
					source: "release",
					fromVersion: "0.10.0",
					toVersion: "0.11.0",
					bytes: 0,
					chunkBytes: 0,
					error: "",
					upToDate: false,
					completedAt: 0,
				});
			},
		);
		mocks.fetch.mockImplementation(async (url: string) => {
			if (url === "/api/dk/servers") {
				return { ok: true, json: async () => serverPayload("offline") };
			}
			return { ok: true, json: async () => ({}) };
		});

		vi.useFakeTimers();
		try {
			render(
				<AgentUpdateQueueDialog
					open
					onOpenChange={vi.fn()}
					plans={[plan({ serverID: "srv1" }), plan({ serverID: "srv2" })]}
				/>,
				{ wrapper },
			);

			fireEvent.click(screen.getByRole("button", { name: /Update 2 agents/ }));

			await act(async () => {
				await vi.advanceTimersByTimeAsync(150000);
			});

			expect(calls).toEqual(["srv1"]);
			expect(screen.getByText("0 of 2 agents updated")).toBeInTheDocument();
			expect(screen.getByRole("button", { name: /Retry Server srv1/ })).toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps the queue alive when the stop option is off", async () => {
		const calls: string[] = [];
		mocks.stream.mockImplementation(
			async (serverID: string, onState: (s: AgentUpdateState) => void) => {
				calls.push(serverID);
				onState({
					step: "done",
					source: "release",
					fromVersion: "0.10.0",
					toVersion: "0.11.0",
					bytes: 0,
					chunkBytes: 0,
					error: "",
					upToDate: false,
					completedAt: 0,
				});
			},
		);
		mocks.fetch.mockImplementation(async (url: string) => {
			if (url === "/api/dk/servers") {
				return { ok: true, json: async () => serverPayload("offline") };
			}
			return { ok: true, json: async () => ({}) };
		});

		vi.useFakeTimers();
		try {
			render(
				<AgentUpdateQueueDialog
					open
					onOpenChange={vi.fn()}
					plans={[plan({ serverID: "srv1" }), plan({ serverID: "srv2" })]}
				/>,
				{ wrapper },
			);

			fireEvent.click(screen.getByRole("checkbox", { name: /Stop if an agent/ }));

			fireEvent.click(screen.getByRole("button", { name: /Update 2 agents/ }));

			await act(async () => {
				await vi.advanceTimersByTimeAsync(300000);
			});

			expect(calls).toEqual(["srv1", "srv2"]);
			expect(screen.getByText("0 of 2 agents updated")).toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});

	it("keeps the queue alive when a server has no agent binary", async () => {
		const calls: string[] = [];
		mocks.stream.mockImplementation(
			async (serverID: string, onState: (s: AgentUpdateState) => void) => {
				calls.push(serverID);
				if (serverID === "srv1") {
					onState({
						step: "error",
						source: "release",
						fromVersion: "0.10.0",
						toVersion: "0.11.0",
						bytes: 0,
						chunkBytes: 0,
						error: "no active channel",
						upToDate: false,
						completedAt: 0,
					});
					return;
				}
				onState({
					step: "done",
					source: "release",
					fromVersion: "0.10.0",
					toVersion: "0.11.0",
					bytes: 0,
					chunkBytes: 0,
					error: "",
					upToDate: false,
					completedAt: 0,
				});
			},
		);
		let polls = 0;
		mocks.fetch.mockImplementation(async (url: string) => {
			if (url === "/api/dk/servers") {
				polls += 1;
				return {
					ok: true,
					json: async () => serverPayload(polls % 2 === 1 ? "offline" : "online"),
				};
			}
			return { ok: true, json: async () => ({}) };
		});

		vi.useFakeTimers();
		try {
			render(
				<AgentUpdateQueueDialog
					open
					onOpenChange={vi.fn()}
					plans={[
						plan({ serverID: "srv1" }),
						plan({
							serverID: "srv2",
							available: false,
							error: "no agent binary available for linux/amd64",
						}),
						plan({ serverID: "srv3" }),
					]}
				/>,
				{ wrapper },
			);

			expect(screen.getByText("no agent binary available for linux/amd64")).toBeInTheDocument();

			fireEvent.click(screen.getByRole("button", { name: /Update 2 agents/ }));

			await act(async () => {
				await vi.advanceTimersByTimeAsync(20000);
			});

			expect(calls).toEqual(["srv1", "srv3"]);
			expect(screen.getByText("1 of 2 agents updated")).toBeInTheDocument();
			expect(screen.getByText("no active channel")).toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});
});
