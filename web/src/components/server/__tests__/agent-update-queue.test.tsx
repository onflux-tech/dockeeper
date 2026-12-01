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
	canMuteAlerts: true,
	canManageSettings: true,
	servers: [] as ServerRecord[],
	versions: [] as AgentVersionPlan[],
	latest: "",
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => {
		if (cap === "alerts.manage") return mocks.canMuteAlerts;
		if (cap === "settings.manage") return mocks.canManageSettings;
		return true;
	},
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: vi.fn(),
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: mocks.servers }),
}));

vi.mock("@/hooks/use-settings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/use-settings")>();
	return {
		...actual,
		streamAgentUpdate: (serverId: string, onState: (state: AgentUpdateState) => void) =>
			mocks.stream(serverId, onState),
		useAgentVersions: () => ({ data: mocks.versions }),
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
		mocks.canMuteAlerts = true;
		mocks.canManageSettings = true;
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
		fireEvent.click(screen.getByRole("button", { name: /Update 1 agents/ }));

		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(screen.getByText("1 of 1 agents updated")).toBeInTheDocument();

		rerender(<AgentUpdateQueueDialog open={false} onOpenChange={vi.fn()} plans={plans} />);
		rerender(<AgentUpdateQueueDialog open onOpenChange={vi.fn()} plans={plans} />);
		expect(screen.getByText("Update 1 agents to 0.11.0?")).toBeInTheDocument();
	});

	it("recovers cleanly if polling /api/dk/servers throws transiently", async () => {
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
				return { ok: true, json: async () => serverPayload("online") };
			}
			return { ok: true, json: async () => ({}) };
		});

		vi.useFakeTimers();
		try {
			render(
				<AgentUpdateQueueDialog open onOpenChange={vi.fn()} plans={[plan({ serverID: "srv1" })]} />,
				{ wrapper },
			);
			fireEvent.click(screen.getByRole("button", { name: /Update 1 agents/ }));

			await act(async () => {
				await vi.advanceTimersByTimeAsync(10000);
			});

			expect(screen.getByText("1 of 1 agents updated")).toBeInTheDocument();
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("AgentVersionsPanel", () => {
	it("deduplicates outdated summaries, shows 0 latest, dev build, status dots and offline tooltip", async () => {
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
				toVersion: "",
				available: false,
			}),
		];

		render(<AgentVersionsPanel />, { wrapper });

		expect(screen.getAllByText("on 0.10.0")).toHaveLength(1);
		expect(screen.getByText("2")).toBeInTheDocument();
		expect(screen.getByText("on 0.11.0, the latest")).toBeInTheDocument();
		expect(screen.getByText("0")).toBeInTheDocument();
		expect(screen.getAllByText("dev build")).toHaveLength(2);
		expect(screen.queryByText(/dev build · skip/)).toBeNull();

		const buttons = screen.getAllByRole("button", { name: /^Update$/ });
		expect(buttons[0]).toBeEnabled();
		expect(buttons[1]).toBeDisabled();

		await user.hover(buttons[1].parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe("Server is offline");
	});
});
