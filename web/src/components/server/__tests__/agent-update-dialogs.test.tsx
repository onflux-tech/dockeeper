import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { AgentUpdatePlan, AgentUpdateState } from "@/hooks/use-settings";
import type { ServerRecord } from "@/types/pocketbase";
import { AgentUpdateDialog } from "../agent-update-dialogs";

const mocks = vi.hoisted(() => ({
	plan: undefined as AgentUpdatePlan | undefined,
	loading: false,
	planError: null as Error | null,
	refetchPlan: vi.fn(),
	canMuteAlerts: true,
	state: {
		step: "idle",
		source: "",
		fromVersion: "",
		toVersion: "",
		bytes: 0,
		chunkBytes: 0,
		error: "",
		upToDate: false,
		completedAt: 0,
	} as AgentUpdateState,
	mutate: vi.fn(),
	reset: vi.fn(),
	abort: vi.fn(),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => (cap === "alerts.manage" ? mocks.canMuteAlerts : true),
}));

vi.mock("@/hooks/use-settings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/use-settings")>();
	return {
		...actual,
		useAgentUpdatePlan: () => ({
			data: mocks.plan,
			isLoading: mocks.loading,
			isError: Boolean(mocks.planError),
			error: mocks.planError,
			refetch: mocks.refetchPlan,
		}),
		useAgentUpdate: () => ({
			state: mocks.state,
			mutate: mocks.mutate,
			reset: mocks.reset,
			abort: mocks.abort,
			isPending: false,
		}),
	};
});

const serverFixture: ServerRecord = {
	id: "srv1",
	collectionId: "servers",
	collectionName: "servers",
	created: "",
	updated: "",
	name: "TakeFlow PROD",
	hostname: "prod",
	ip_address: "10.0.0.1",
	os: "linux",
	arch: "amd64",
	docker_version: "27.0.0",
	agent_version: "0.10.0",
	agent_runtime: "host",
	status: "online",
	orchestrator: "none",
	last_seen: "",
	enrolled_at: "",
	labels: {},
	cert_expires_at: "",
	description: "",
	cpu_model: "",
	cpu_cores: 0,
	mem_total: 0,
	current_cpu: 0,
	current_ram: 0,
	current_disk: 0,
	uptime_seconds: 0,
	tags: [],
	connectivity_status: "healthy",
	connectivity_checked_at: "",
	connectivity_latency_ms: 0,
	connectivity_details: null,
	view_scope: "auto",
};

const releasePlan: AgentUpdatePlan = {
	source: "release",
	from_version: "0.10.0",
	to_version: "0.11.0",
	available: true,
	agent_runtime: "host",
};

function renderDialog(server: ServerRecord = serverFixture) {
	return render(<AgentUpdateDialog open onOpenChange={vi.fn()} server={server} />);
}

describe("AgentUpdateDialog", () => {
	beforeEach(() => {
		mocks.plan = { ...releasePlan };
		mocks.loading = false;
		mocks.planError = null;
		mocks.refetchPlan.mockReset();
		mocks.canMuteAlerts = true;
		mocks.state = {
			step: "idle",
			source: "",
			fromVersion: "",
			toVersion: "",
			bytes: 0,
			chunkBytes: 0,
			error: "",
			upToDate: false,
			completedAt: 0,
		};
		mocks.mutate.mockClear();
		mocks.reset.mockClear();
		mocks.abort.mockClear();
	});

	it("shows the versions, the platform and the release notes of the target", () => {
		renderDialog();

		expect(screen.getByText("Update the agent on TakeFlow PROD?")).toBeInTheDocument();
		expect(screen.getByText("0.10.0")).toBeInTheDocument();
		expect(screen.getByText("0.11.0")).toBeInTheDocument();
		expect(screen.getByText("linux/amd64")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Release notes/ })).toHaveAttribute(
			"href",
			"https://github.com/onflux-tech/dockeeper/releases/tag/v0.11.0",
		);
	});

	it("strips leading v prefix from displayed versions and shows inline plan error with retry", () => {
		mocks.plan = {
			...releasePlan,
			from_version: "v0.9.0",
			to_version: "v0.10.0",
		};
		const { rerender } = renderDialog();
		expect(screen.getByText("0.9.0")).toBeInTheDocument();
		expect(screen.getByText("0.10.0")).toBeInTheDocument();

		mocks.plan = undefined;
		mocks.planError = new Error("plan check failed");
		rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={serverFixture} />);
		expect(screen.getByText("plan check failed")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Update agent/ })).toBeDisabled();
		fireEvent.click(screen.getByRole("button", { name: /Retry/ }));
		expect(mocks.refetchPlan).toHaveBeenCalled();
	});

	it("hides the release notes when the agent comes from the manager bundle", () => {
		mocks.plan = { ...releasePlan, source: "bundled" };
		renderDialog();

		expect(screen.queryByRole("link", { name: /Release notes/ })).toBeNull();
		expect(screen.getByText("bundled")).toBeInTheDocument();
		expect(screen.getByText(/bundled with it \(0\.11\.0\)/)).toBeInTheDocument();
	});

	it("hides alert mute checkbox when alerts.manage capability is absent", () => {
		mocks.canMuteAlerts = false;
		renderDialog();

		expect(screen.queryByRole("checkbox")).toBeNull();
	});

	it("closes cleanly without waiting when upToDate is reported", () => {
		const onOpenChange = vi.fn();
		const { rerender } = render(
			<AgentUpdateDialog open onOpenChange={onOpenChange} server={serverFixture} />,
		);

		fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "done",
			upToDate: true,
			toVersion: "0.10.0",
		};
		rerender(<AgentUpdateDialog open onOpenChange={onOpenChange} server={serverFixture} />);

		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(screen.queryByText(/Agent restarts and reconnects/)).toBeNull();
	});

	it("warns that recreating the container reverts the binary", () => {
		mocks.plan = { ...releasePlan, agent_runtime: "docker" };
		renderDialog();

		expect(screen.getByText(/Recreating the container reverts the binary/)).toBeInTheDocument();
	});

	it("creates a blackout window of ten minutes when the alerts are muted", async () => {
		const user = userEvent.setup();
		const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
		globalThis.fetch = fetchMock;
		renderDialog();

		await user.click(screen.getByRole("checkbox"));
		await user.click(screen.getByRole("button", { name: /Update agent/ }));

		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe("/api/dk/blackout-windows");
		const body = JSON.parse(init.body);
		expect(body.server_ids).toEqual(["srv1"]);
		expect(body.duration_minutes).toBe(10);
		expect(body.enabled).toBe(true);
		expect(mocks.mutate).toHaveBeenCalledWith("srv1");
	});

	it("shows the four steps of the update while the agent is being updated", async () => {
		const user = userEvent.setup();
		const { rerender } = renderDialog();

		await user.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "downloading",
			source: "release",
			fromVersion: "0.10.0",
			toVersion: "0.11.0",
			bytes: 25798208,
			chunkBytes: 65536,
		};
		rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={serverFixture} />);

		expect(screen.getByText("Updating TakeFlow PROD to 0.11.0")).toBeInTheDocument();
		expect(
			screen.getByText("Downloaded dockeeper-agent_0.11.0_linux_amd64.tar.gz"),
		).toBeInTheDocument();
		expect(screen.getByText("24.6 MB")).toBeInTheDocument();
		expect(screen.getByText("Sending it over the agent's connection")).toBeInTheDocument();
		expect(screen.getByText("64 KB chunks")).toBeInTheDocument();
		expect(screen.getByText("Agent checks the SHA-256 and swaps the binary")).toBeInTheDocument();
		expect(screen.getByText("Agent restarts and reconnects")).toBeInTheDocument();
	});

	it("swaps the origin and the target version when the release download fails", async () => {
		const user = userEvent.setup();
		const { rerender } = renderDialog();

		await user.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "fallback",
			source: "bundled",
			fromVersion: "0.10.0",
			toVersion: "0.10.5",
		};
		rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={serverFixture} />);

		expect(screen.getByText("Updating TakeFlow PROD to 0.10.5")).toBeInTheDocument();
		expect(screen.getByText("Agent · 0.10.0 → 0.10.5")).toBeInTheDocument();
	});

	it("shows exact SHA-256 failure copy, copies error, and resets on Try again", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
		const { rerender } = renderDialog();

		fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "error",
			failedAtStep: "uploading",
			error: "checksum mismatch: expected 9f2c1d0a, got 41ab77e3",
			fromVersion: "0.10.0",
			toVersion: "0.11.0",
		};
		rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={serverFixture} />);

		expect(screen.getByText("The agent wasn't updated")).toBeInTheDocument();
		expect(screen.getByText("The SHA-256 on the agent didn't match")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Nothing changed: the agent threw the file away before touching its binary. TakeFlow PROD stayed online on 0.10.0.",
			),
		).toBeInTheDocument();

		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: /Copy error/ }));
		});
		expect(writeText).toHaveBeenCalledWith("checksum mismatch: expected 9f2c1d0a, got 41ab77e3");

		fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
		expect(mocks.reset).toHaveBeenCalled();
		expect(screen.getByText("Update the agent on TakeFlow PROD?")).toBeInTheDocument();
	});

	it("shows the systemd commands with timeout clock and copies them when not back", async () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(new Date(2026, 10, 30, 14, 32, 0));
			const writeText = vi.fn().mockResolvedValue(undefined);
			Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
			const { rerender } = renderDialog();

			await act(async () => {
				fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));
			});

			mocks.state = {
				...mocks.state,
				step: "done",
				source: "release",
				fromVersion: "0.10.0",
				toVersion: "0.11.0",
				bytes: 25798208,
				completedAt: Date.now(),
			};
			const offlineServer = { ...serverFixture, status: "offline" as const };
			rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={offlineServer} />);

			await act(async () => {
				vi.advanceTimersByTime(2 * 60 * 1000 + 10);
			});
			rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={offlineServer} />);

			expect(screen.getByText("TakeFlow PROD hasn't reconnected")).toBeInTheDocument();
			expect(screen.getByText(/Binary swapped at .* · offline for 2 min/)).toBeInTheDocument();
			expect(screen.getByText(/systemctl status dockeeper-agent/)).toBeInTheDocument();

			await act(async () => {
				fireEvent.click(screen.getByRole("button", { name: /Copy commands/ }));
			});
			expect(writeText).toHaveBeenCalledWith(
				expect.stringContaining("systemctl status dockeeper-agent"),
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it("marks download failed when error happens before download completes", async () => {
		const user = userEvent.setup();
		const { rerender } = renderDialog();

		await user.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "error",
			failedAtStep: "resolved",
			error: "download failed",
			fromVersion: "0.10.0",
			toVersion: "0.11.0",
		};
		rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={serverFixture} />);

		expect(
			screen.getByText("Prepare dockeeper-agent_0.11.0_linux_amd64.tar.gz"),
		).toBeInTheDocument();
		expect(screen.queryByText("The SHA-256 on the agent didn't match")).toBeNull();
	});

	it("shows docker recovery commands when agent_runtime is docker", async () => {
		vi.useFakeTimers();
		try {
			const writeText = vi.fn().mockResolvedValue(undefined);
			Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
			const dockerServer = { ...serverFixture, agent_runtime: "docker" } as ServerRecord;
			mocks.plan = { ...releasePlan, agent_runtime: "docker" };
			const { rerender } = renderDialog(dockerServer);

			await act(async () => {
				fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));
			});

			mocks.state = {
				...mocks.state,
				step: "done",
				source: "release",
				fromVersion: "0.10.0",
				toVersion: "0.11.0",
			};
			const offlineDocker = { ...dockerServer, status: "offline" as const };
			rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={offlineDocker} />);

			await act(async () => {
				vi.advanceTimersByTime(2 * 60 * 1000 + 10);
			});
			rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={offlineDocker} />);

			expect(screen.getByText(/docker ps -a --filter name=dockeeper-agent/)).toBeInTheDocument();
			expect(screen.queryByText(/systemctl status/)).toBeNull();

			await act(async () => {
				fireEvent.click(screen.getByRole("button", { name: /Copy commands/ }));
			});
			expect(writeText).toHaveBeenCalledWith(
				expect.stringContaining("docker restart dockeeper-agent"),
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not declare done before agent restarts even when manager already wrote target version", () => {
		const initialServer = {
			...serverFixture,
			last_seen: "2026-11-30T14:00:00Z",
		};
		const { rerender } = renderDialog(initialServer);
		fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "done",
			source: "release",
			fromVersion: "0.10.0",
			toVersion: "0.11.0",
			completedAt: Date.now(),
		};
		const preRestartServer = {
			...initialServer,
			status: "online" as const,
			agent_version: "0.11.0",
		};
		rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={preRestartServer} />);

		expect(screen.queryByText("TakeFlow PROD runs agent 0.11.0")).toBeNull();
		expect(screen.getByText("Agent restarts and reconnects")).toBeInTheDocument();
	});

	it("completes with DoneBody duration and Details toast after wentOffline or verified fast restart", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-11-30T14:00:00Z"));
		const toastSpy = vi.spyOn(toast, "success");
		try {
			const baseServer = {
				...serverFixture,
				last_seen: "2026-11-30T14:00:00Z",
			};
			const { rerender } = renderDialog(baseServer);
			fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));

			mocks.state = {
				...mocks.state,
				step: "done",
				source: "release",
				fromVersion: "0.10.0",
				toVersion: "0.11.0",
				completedAt: Date.now(),
			};
			rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={baseServer} />);

			act(() => {
				vi.advanceTimersByTime(7000);
			});
			const fastRestartedServer = {
				...baseServer,
				status: "online" as const,
				agent_version: "0.11.0",
				last_seen: "2026-11-30T14:00:07Z",
			};
			rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={fastRestartedServer} />);

			expect(screen.getByText("TakeFlow PROD runs agent 0.11.0")).toBeInTheDocument();
			expect(screen.getByText("7 s")).toBeInTheDocument();
			expect(toastSpy).toHaveBeenCalledWith(
				"Agent updated on TakeFlow PROD",
				expect.objectContaining({
					action: expect.objectContaining({ label: "Details" }),
				}),
			);
		} finally {
			toastSpy.mockRestore();
			vi.useRealTimers();
		}
	});

	it("fails on rollback when agent reconnects on old version after going offline", () => {
		const { rerender } = renderDialog();
		fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "done",
			source: "release",
			fromVersion: "0.10.0",
			toVersion: "0.11.0",
		};
		rerender(
			<AgentUpdateDialog
				open
				onOpenChange={vi.fn()}
				server={{ ...serverFixture, status: "offline" }}
			/>,
		);
		rerender(
			<AgentUpdateDialog
				open
				onOpenChange={vi.fn()}
				server={{ ...serverFixture, status: "online", agent_version: "0.10.0" }}
			/>,
		);

		expect(screen.getByText("The agent wasn't updated")).toBeInTheDocument();
		expect(screen.getByText("Agent reconnected on 0.10.0 instead of 0.11.0.")).toBeInTheDocument();
	});

	it("preserves in-flight progress across close and reopen and aborts on unmount", () => {
		const { rerender, unmount } = renderDialog();
		fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "downloading",
			fromVersion: "0.10.0",
			toVersion: "0.11.0",
		};
		rerender(<AgentUpdateDialog open={false} onOpenChange={vi.fn()} server={serverFixture} />);
		rerender(<AgentUpdateDialog open onOpenChange={vi.fn()} server={serverFixture} />);

		expect(screen.getByText("Updating TakeFlow PROD to 0.11.0")).toBeInTheDocument();
		unmount();
		expect(mocks.abort).toHaveBeenCalled();
	});

	it("aborts in-flight update when switching to another server without unmounting", () => {
		const { rerender } = renderDialog();
		fireEvent.click(screen.getByRole("button", { name: /Update agent/ }));

		mocks.state = {
			...mocks.state,
			step: "downloading",
			fromVersion: "0.10.0",
			toVersion: "0.11.0",
		};
		rerender(<AgentUpdateDialog open={false} onOpenChange={vi.fn()} server={serverFixture} />);
		rerender(
			<AgentUpdateDialog
				open
				onOpenChange={vi.fn()}
				server={{ ...serverFixture, id: "srv2", name: "Other Server" }}
			/>,
		);

		expect(mocks.abort).toHaveBeenCalled();
		expect(screen.getByText(/Update the agent on Other Server/)).toBeInTheDocument();
	});
});
