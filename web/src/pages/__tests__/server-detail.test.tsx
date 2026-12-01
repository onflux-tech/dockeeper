import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";

const mocks = vi.hoisted(() => ({
	status: "online",
	agentVersion: "v0.9.0",
	orchestrator: "docker",
	viewScope: "auto",
	canViewHostApps: true,
	capabilities: [
		"containers.view",
		"host.apps.view",
		"proxies.view",
		"volumes.view",
		"backups.view",
		"settings.manage",
		"events.view",
	],
	plan: {
		source: "release",
		from_version: "v0.9.0",
		to_version: "v0.10.0",
		available: true,
		agent_runtime: "host",
	},
	appSummary: { total: 12, by_server: { abc: 9 } },
	containerSummary: {
		total: 130,
		running: 120,
		stopped: 10,
		by_server: { abc: 128 },
		server_by_container: {},
	},
	backupPolicies: [] as { id: string; server: string; enabled: boolean }[],
	backupRecords: [
		{ id: "b1", status: "failed", volume_name: "data", policy: "p1", started_at: "" },
		{ id: "b2", status: "success", volume_name: "data", policy: "p1", started_at: "" },
	],
	hostApps: [] as { id: string; name: string; source: string; status: string }[],
	hostProcesses: [] as { id: string; pid: number; name: string }[],
}));

vi.mock("@/hooks/use-record", () => ({
	useRecord: () => ({
		data: {
			id: "abc",
			name: "srv",
			hostname: "srv",
			status: mocks.status,
			last_seen: "2026-11-30T14:02:00",
			agent_version: mocks.agentVersion,
			agent_runtime: "host",
			orchestrator: mocks.orchestrator,
			view_scope: mocks.viewScope,
			os: "linux",
			arch: "amd64",
			ip_address: "10.0.4.21",
			uptime_seconds: 510 * 86_400,
			tags: [],
		},
		isLoading: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({
		data: { items: [], totalItems: 50, totalPages: 1 },
		isLoading: false,
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: () => {},
}));

vi.mock("@/hooks/use-server-metrics", () => ({
	useServerMetrics: () => ({
		data: [],
		isLoading: false,
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-host-inventory", () => ({
	useHostApps: () => ({
		data: mocks.hostApps,
		isLoading: false,
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
	useHostProcesses: () => ({
		data: mocks.hostProcesses,
		isLoading: false,
		isPending: false,
		isError: false,
		failureCount: 0,
		refetch: vi.fn(),
	}),
	useHostAppSummary: () => ({ data: mocks.appSummary }),
}));

vi.mock("@/hooks/use-containers", () => ({
	useContainerSummary: () => ({ data: mocks.containerSummary }),
}));

vi.mock("@/hooks/use-alerts", () => ({
	useAlertRules: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock("@/hooks/use-health-checks", () => ({
	useHealthChecks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupPolicies: () => ({
		data: mocks.backupPolicies,
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
	useBackupRecords: () => ({
		data: mocks.backupRecords,
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
	useTriggerBackup: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-proxies", () => ({
	useProxyInstances: () => ({
		data: { items: [], totalItems: 0 },
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
	useProxyRoutes: () => ({
		data: { items: [], totalItems: 23 },
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-images", () => ({
	useImagesList: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) =>
		cap === "host.apps.view" ? mocks.canViewHostApps : mocks.capabilities.includes(cap),
	useCapabilities: () => mocks.capabilities,
	useIsSuperuser: () => false,
}));

vi.mock("@/hooks/use-settings", () => ({
	useAgentUpdatePlan: () => ({ data: mocks.plan }),
	useBlackoutWindows: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
	useSettings: () => ({ data: [] }),
	getSettingValue: () => "",
}));

vi.mock("@/hooks/use-host-actions", () => ({
	useHostAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/components/server/server-switcher", () => ({
	ServerSwitcher: ({ server }: { server: { name: string } }) => <h1>{server.name}</h1>,
}));
vi.mock("@/components/server/server-new-menu", () => ({ ServerNewMenu: () => null }));
vi.mock("@/components/server/server-actions-menu", () => ({ ServerActionsMenu: () => null }));
vi.mock("@/components/server/agent-update-dialogs", () => ({ AgentUpdateDialog: () => null }));
vi.mock("@/components/server/edit-server-dialog", () => ({ EditServerDialog: () => null }));
vi.mock("@/components/volumes/create-volume-dialog", () => ({ CreateVolumeDialog: () => null }));
vi.mock("@/components/backups/policy-dialog", () => ({ PolicyDialog: () => null }));
vi.mock("@/components/server/container-table", () => ({
	ContainerTable: () => <div data-testid="container-table" />,
}));
vi.mock("@/components/server/host-apps-table", () => ({
	HostAppsTable: () => <div data-testid="host-apps-table" />,
}));
vi.mock("@/components/server/host-processes-table", () => ({
	HostProcessesTable: () => <div data-testid="host-processes-table" />,
}));
vi.mock("@/components/server/host-backups-card", () => ({
	HostBackupsCard: () => <div data-testid="host-backups-card" />,
}));
vi.mock("@/components/server/host-notice", () => ({ HostNotice: () => null }));

import ServerDetailPage from "../server-detail";

function renderPage() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		<QueryClientProvider client={queryClient}>
			<TooltipProvider>
				<MemoryRouter initialEntries={["/servers/abc"]}>
					<Routes>
						<Route path="/servers/:id" element={<ServerDetailPage />} />
					</Routes>
				</MemoryRouter>
			</TooltipProvider>
		</QueryClientProvider>,
	);
}

describe("ServerDetailPage", () => {
	beforeEach(() => {
		mocks.status = "online";
		mocks.agentVersion = "v0.9.0";
		mocks.capabilities = [
			"containers.view",
			"host.apps.view",
			"proxies.view",
			"volumes.view",
			"backups.view",
			"settings.manage",
			"events.view",
		];
		mocks.plan = {
			source: "release",
			from_version: "v0.9.0",
			to_version: "v0.10.0",
			available: true,
			agent_runtime: "host",
		};
		mocks.hostApps = [];
		mocks.hostProcesses = [];
		mocks.backupRecords = [
			{ id: "b1", status: "failed", volume_name: "data", policy: "p1", started_at: "" },
			{ id: "b2", status: "success", volume_name: "data", policy: "p1", started_at: "" },
		];
	});

	it("shows the seven tabs of the prototype with their counters", () => {
		renderPage();

		expect(screen.getByRole("button", { name: "Overview" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Apps/ })).toHaveTextContent("9");
		expect(screen.getByRole("button", { name: /^Containers/ })).toHaveTextContent("128");
		expect(screen.getByRole("button", { name: /^Processes/ })).toHaveTextContent("50");
		expect(screen.getByRole("button", { name: /^Network & proxy/ })).toHaveTextContent("23");
		expect(screen.getByRole("button", { name: "Storage" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Backups/ })).toHaveTextContent("1");

		expect(screen.getByText("Resources")).toBeInTheDocument();
		expect(screen.getByText("Top workloads")).toBeInTheDocument();
		expect(screen.getByText("Needs attention")).toBeInTheDocument();
		expect(screen.getByText("Up next")).toBeInTheDocument();
	});

	it("hides the tab whose capability is missing", () => {
		mocks.capabilities = ["containers.view"];
		renderPage();

		expect(screen.queryByRole("button", { name: /^Apps/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Network & proxy/ })).toBeNull();
		expect(screen.getByRole("button", { name: /^Containers/ })).toBeInTheDocument();
	});

	it("shows the update button with the target version", () => {
		renderPage();

		expect(screen.getByRole("button", { name: /Update agent to 0\.10\.0/ })).toBeInTheDocument();
	});

	it("hides the update button when the agent is up to date", () => {
		mocks.plan = { ...mocks.plan, available: false };
		renderPage();

		expect(screen.queryByRole("button", { name: /Update agent to/ })).toBeNull();
	});

	it("shows the offline banner when the server is offline", () => {
		mocks.status = "offline";
		renderPage();

		expect(screen.getByText("The agent disconnected at 14:02")).toBeInTheDocument();
	});

	it("renders the expected content and states across tabs", async () => {
		mocks.hostProcesses = [{ id: "pr1", pid: 42, name: "node" }];
		const user = userEvent.setup();
		renderPage();

		await user.click(screen.getByRole("button", { name: /^Apps/ }));
		expect(screen.getByTestId("host-apps-table")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /^Containers/ }));
		expect(screen.getByTestId("container-table")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /^Processes/ }));
		expect(screen.getByTestId("host-processes-table")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /^Network & proxy/ }));
		expect(screen.getByText("No proxy detected")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Storage" }));
		expect(screen.getByText("No volumes yet")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /^Backups/ }));
		expect(screen.getByTestId("host-backups-card")).toBeInTheDocument();
	});
});
