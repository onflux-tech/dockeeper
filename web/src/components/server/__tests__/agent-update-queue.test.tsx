import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AgentUpdateState, AgentVersionPlan } from "@/hooks/use-settings";
import type { ServerRecord } from "@/types/pocketbase";
import { AgentUpdateQueueDialog, AgentVersionsPanel } from "../agent-update-queue";

const mocks = vi.hoisted(() => ({
	stream: vi.fn(),
	fetch: vi.fn(),
	refetchServers: vi.fn(),
	refetchVersions: vi.fn(),
	canMuteAlerts: true,
	canManageSettings: true,
	canViewServers: true,
	canManageServers: true,
	serversLoading: false,
	serversError: null as Error | null,
	versionsLoading: false,
	versionsError: null as Error | null,
	realtimeCalls: [] as Array<{ name: string; debounceMs?: number; enabled?: boolean }>,
	servers: [] as ServerRecord[],
	versions: [] as AgentVersionPlan[],
	latest: "",
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => {
		if (cap === "alerts.manage") return mocks.canMuteAlerts;
		if (cap === "settings.manage") return mocks.canManageSettings;
		if (cap === "servers.view") return mocks.canViewServers;
		if (cap === "servers.manage") return mocks.canManageServers;
		return true;
	},
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: (name: string, debounceMs?: number, enabled?: boolean) => {
		mocks.realtimeCalls.push({ name, debounceMs, enabled });
	},
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: mocks.servers,
		isLoading: mocks.serversLoading,
		isError: Boolean(mocks.serversError),
		error: mocks.serversError,
		refetch: mocks.refetchServers,
	}),
}));

vi.mock("@/hooks/use-settings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/use-settings")>();
	return {
		...actual,
		streamAgentUpdate: (
			serverId: string,
			onState: (state: AgentUpdateState) => void,
			signal?: AbortSignal,
		) => mocks.stream(serverId, onState, signal),
		useAgentVersions: () => ({
			data: mocks.versions,
			isLoading: mocks.versionsLoading,
			isError: Boolean(mocks.versionsError),
			error: mocks.versionsError,
			refetch: mocks.refetchVersions,
		}),
		useLatestRelease: () => ({ data: mocks.latest ? { latest: mocks.latest } : undefined }),
	};
});

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return (
		<QueryClientProvider client={client}>
			<TooltipProvider>{children}</TooltipProvider>
		</QueryClientProvider>
	);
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

function serverPayload(status: string, agentVersion = "0.11.0", lastSeen = "") {
	return ["srv1", "srv2", "srv3"].map((id) => ({
		id,
		name: `Server ${id}`,
		status,
		os: "linux",
		arch: "amd64",
		agent_version: agentVersion,
		last_seen: lastSeen,
	}));
}

describe("AgentUpdateQueueDialog", () => {
	beforeEach(() => {
		mocks.stream.mockReset();
		mocks.fetch.mockReset();
		mocks.refetchServers.mockReset();
		mocks.refetchVersions.mockReset();
		mocks.canMuteAlerts = true;
		mocks.canManageSettings = true;
		mocks.canViewServers = true;
		mocks.canManageServers = true;
		mocks.serversLoading = false;
		mocks.serversError = null;
		mocks.versionsLoading = false;
		mocks.versionsError = null;
		mocks.realtimeCalls = [];
		mocks.servers = [];
		mocks.versions = [];
		mocks.latest = "";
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

	it("resets phase and entries when reopened and hides mute checkbox without alerts.manage", async () => {
		mocks.canMuteAlerts = false;
		mocks.stream.mockImplementation(async (_id: string, onState: (s: AgentUpdateState) => void) => {
			onState({
				step: "done",
				source: "release",
				fromVersion: "0.10.0",
				toVersion: "0.10.0",
				bytes: 0,
				chunkBytes: 0,
				error: "",
				upToDate: true,
				completedAt: 0,
			});
		});

		const plans = [plan({ serverID: "srv1" })];
		const { rerender } = render(
			<AgentUpdateQueueDialog open onOpenChange={vi.fn()} plans={plans} />,
			{ wrapper },
		);

		expect(screen.queryByRole("checkbox", { name: /Mute alerts/ })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: /Update 1 agent$/ }));

		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(screen.getByText("1 of 1 agent updated")).toBeInTheDocument();

		rerender(<AgentUpdateQueueDialog open={false} onOpenChange={vi.fn()} plans={plans} />);
		rerender(<AgentUpdateQueueDialog open onOpenChange={vi.fn()} plans={plans} />);
		expect(screen.getByText("Update 1 agent to 0.11.0?")).toBeInTheDocument();
	});

	it("recovers cleanly if polling /api/dk/servers throws transiently and finishes with back in timing", async () => {
		mocks.stream.mockImplementation(async (_id: string, onState: (s: AgentUpdateState) => void) => {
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
		});
		let polls = 0;
		mocks.fetch.mockImplementation(async (url: string) => {
			if (url === "/api/dk/servers") {
				polls += 1;
				if (polls === 1) throw new Error("network hiccup");
				return {
					ok: true,
					json: async () =>
						serverPayload("online", "0.11.0", new Date(Date.now() + 2000).toISOString()),
				};
			}
			return { ok: true, json: async () => ({}) };
		});

		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-11-30T14:00:00Z"));
		try {
			render(
				<AgentUpdateQueueDialog open onOpenChange={vi.fn()} plans={[plan({ serverID: "srv1" })]} />,
				{ wrapper },
			);
			fireEvent.click(screen.getByRole("button", { name: /Update 1 agent$/ }));

			await act(async () => {
				await vi.advanceTimersByTimeAsync(10000);
			});

			expect(screen.getByText("1 of 1 agent updated")).toBeInTheDocument();
			expect(screen.getByText(/0\.11\.0 · back in \d+ s/)).toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});

	it("allows opting into dev build replacement, supports Stop after this one, and retries failed server", async () => {
		const calls: string[] = [];
		let srv1Attempts = 0;
		let releaseFirstStream!: () => void;
		mocks.stream.mockImplementation(
			async (serverID: string, onState: (s: AgentUpdateState) => void) => {
				calls.push(serverID);
				if (serverID === "srv1") {
					srv1Attempts += 1;
					if (srv1Attempts === 1) {
						await new Promise<void>((resolve) => {
							releaseFirstStream = resolve;
						});
						onState({
							step: "error",
							source: "release",
							fromVersion: "0.10.0",
							toVersion: "0.11.0",
							bytes: 0,
							chunkBytes: 0,
							error: "checksum mismatch",
							upToDate: false,
							completedAt: 0,
						});
						return;
					}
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
						plan({ serverID: "srv2", fromVersion: "dev", available: true }),
					]}
				/>,
				{ wrapper },
			);

			expect(
				screen.getByText(
					"One at a time, top to bottom: the next starts after the previous agent reconnects.",
				),
			).toBeInTheDocument();
			expect(
				screen.getByText(/runs a dev build, which counts as older than any release/i),
			).toBeInTheDocument();

			const checkboxes = screen.getAllByRole("checkbox");
			expect(checkboxes[1]).not.toBeDisabled();
			fireEvent.click(checkboxes[1]);
			expect(screen.getByText("Update 2 agents to 0.11.0?")).toBeInTheDocument();

			fireEvent.click(screen.getByRole("button", { name: /Update 2 agents/ }));
			await act(async () => {
				await Promise.resolve();
				await Promise.resolve();
			});
			fireEvent.click(screen.getByRole("button", { name: "Stop after this one" }));
			releaseFirstStream();

			await act(async () => {
				await vi.advanceTimersByTimeAsync(10000);
			});

			expect(calls).toEqual(["srv1"]);
			expect(screen.getByText("0 of 2 agents updated")).toBeInTheDocument();

			fireEvent.click(screen.getByRole("button", { name: /Retry Server srv1/ }));
			await act(async () => {
				await vi.advanceTimersByTimeAsync(10000);
			});
			expect(calls).toEqual(["srv1", "srv1"]);
			expect(screen.getByText("1 of 2 agents updated")).toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});

	it("preserves running queue phase on close and reopen instead of resetting", async () => {
		mocks.canMuteAlerts = false;
		let finishStream!: () => void;
		let streamAborted = false;
		mocks.stream.mockImplementation(
			(_id: string, _onState: (s: AgentUpdateState) => void, signal?: AbortSignal) => {
				signal?.addEventListener("abort", () => {
					streamAborted = true;
				});
				return new Promise<void>((resolve) => {
					finishStream = resolve;
				});
			},
		);
		const plans = [plan({ serverID: "srv1" })];
		const { rerender, unmount } = render(
			<AgentUpdateQueueDialog open onOpenChange={vi.fn()} plans={plans} />,
			{ wrapper },
		);

		fireEvent.click(screen.getByRole("button", { name: /Update 1 agent$/ }));
		expect(screen.getByText("Updating 1 agent")).toBeInTheDocument();

		rerender(<AgentUpdateQueueDialog open={false} onOpenChange={vi.fn()} plans={plans} />);
		rerender(<AgentUpdateQueueDialog open onOpenChange={vi.fn()} plans={plans} />);
		expect(screen.getByText("Updating 1 agent")).toBeInTheDocument();

		unmount();
		expect(streamAborted).toBe(true);
		await act(async () => {
			finishStream?.();
		});
	});
});

describe("AgentVersionsPanel", () => {
	it("deduplicates outdated summaries, shows 0 latest, dev column, status dots and offline tooltip", async () => {
		const user = userEvent.setup();
		mocks.latest = "0.11.0";
		mocks.servers = [
			{
				id: "s1",
				name: "TakeFlow PROD",
				status: "online",
				os: "linux",
				arch: "amd64",
				agent_version: "0.10.0",
			},
			{
				id: "s2",
				name: "TakeFlow EDGE",
				status: "offline",
				os: "linux",
				arch: "arm64",
				agent_version: "0.10.0",
			},
			{
				id: "s3",
				name: "TakeFlow DEV",
				status: "online",
				os: "windows",
				arch: "amd64",
				agent_version: "dev",
			},
		] as ServerRecord[];
		mocks.versions = [
			plan({ serverID: "s1", name: "TakeFlow PROD", fromVersion: "0.10.0", toVersion: "0.11.0" }),
			plan({
				serverID: "s2",
				name: "TakeFlow EDGE",
				platform: "linux/arm64",
				fromVersion: "0.10.0",
				toVersion: "0.11.0",
			}),
			plan({
				serverID: "s3",
				name: "TakeFlow DEV",
				platform: "windows/amd64",
				fromVersion: "dev",
				toVersion: "0.11.0",
				available: true,
			}),
		];

		render(<AgentVersionsPanel />, { wrapper });

		expect(screen.getAllByText("on 0.10.0")).toHaveLength(1);
		expect(screen.getByText("2")).toBeInTheDocument();
		expect(screen.getByText("on 0.11.0, the latest")).toBeInTheDocument();
		expect(screen.getByText("0")).toBeInTheDocument();
		expect(screen.getByText("dev")).toHaveClass("text-warning");
		expect(screen.getAllByText("dev build")).toHaveLength(2);
		expect(screen.queryByText(/dev build · skip/)).toBeNull();

		const buttons = screen.getAllByRole("button", { name: /^Update$/ });
		expect(buttons[0]).toBeEnabled();
		expect(buttons[1]).toBeDisabled();

		await user.hover(buttons[1].parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe("Server is offline");

		await user.click(buttons[0]);
		expect(screen.getByText("Update the agent on TakeFlow PROD?")).toBeInTheDocument();
	});

	it("gates realtime/servers without servers.view and renders loading, error, plan errors and read-only view", () => {
		mocks.canViewServers = false;
		mocks.canManageServers = false;
		const { rerender } = render(<AgentVersionsPanel />, { wrapper });
		expect(screen.getByText("You can't view fleet agent versions")).toBeInTheDocument();
		expect(mocks.realtimeCalls).toContainEqual({
			name: "servers",
			debounceMs: undefined,
			enabled: false,
		});

		mocks.canViewServers = true;
		mocks.serversError = new Error("servers unavailable");
		rerender(<AgentVersionsPanel />);
		expect(screen.getByText("Couldn't load servers")).toBeInTheDocument();

		mocks.serversError = null;
		mocks.canManageSettings = false;
		mocks.servers = [
			{ id: "s1", name: "TakeFlow PROD", status: "online", os: "linux", arch: "amd64" },
		] as ServerRecord[];
		mocks.versions = [plan({ serverID: "s1", name: "TakeFlow PROD", error: "plan denied" })];
		rerender(<AgentVersionsPanel />);

		expect(screen.getByText("plan denied")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Update/ })).toBeNull();
	});
});
