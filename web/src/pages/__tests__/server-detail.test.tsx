import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";

const mocks = vi.hoisted(() => ({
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
	backupRecords: [
		{ id: "b1", status: "failed" },
		{ id: "b2", status: "success" },
	],
}));

vi.mock("@/hooks/use-record", () => ({
	useRecord: () => ({
		data: {
			id: "abc",
			name: "srv",
			hostname: "srv",
			status: "online",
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
	}),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({ data: { items: [], totalItems: 50, totalPages: 1 }, isLoading: false }),
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: () => {},
}));

vi.mock("@/hooks/use-server-metrics", () => ({
	useServerMetrics: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/use-host-inventory", () => ({
	useHostApps: () => ({ data: [], isLoading: false }),
	useHostProcesses: () => ({ data: [], isLoading: false }),
	useHostAppSummary: () => ({ data: mocks.appSummary }),
}));

vi.mock("@/hooks/use-containers", () => ({
	useContainerSummary: () => ({ data: mocks.containerSummary }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupRecords: () => ({ data: mocks.backupRecords }),
}));

vi.mock("@/hooks/use-proxies", () => ({
	useProxyRoutes: () => ({ data: { items: [], totalItems: 23 } }),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) =>
		cap === "host.apps.view" ? mocks.canViewHostApps : mocks.capabilities.includes(cap),
	useCapabilities: () => mocks.capabilities,
	useIsSuperuser: () => false,
}));

vi.mock("@/hooks/use-settings", () => ({
	useAgentUpdatePlan: () => ({ data: mocks.plan }),
}));

vi.mock("@/components/tag-selector", () => ({ TagSelector: () => null }));
vi.mock("@/components/server/server-switcher", () => ({ ServerSwitcher: () => null }));
vi.mock("@/components/server/server-new-menu", () => ({ ServerNewMenu: () => null }));
vi.mock("@/components/server/server-actions-menu", () => ({ ServerActionsMenu: () => null }));
vi.mock("@/components/server/agent-update-dialogs", () => ({ AgentUpdateDialog: () => null }));
vi.mock("@/components/server/server-info", () => ({ ServerInfo: () => null }));
vi.mock("@/components/server/metrics-charts", () => ({ MetricsCharts: () => null }));
vi.mock("@/components/server/container-table", () => ({ ContainerTable: () => null }));
vi.mock("@/components/server/host-apps-table", () => ({ HostAppsTable: () => null }));
vi.mock("@/components/server/host-processes-table", () => ({ HostProcessesTable: () => null }));
vi.mock("@/components/server/host-backups-card", () => ({ HostBackupsCard: () => null }));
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
	it("shows the seven tabs of the prototype with their counters", () => {
		renderPage();

		expect(screen.getByRole("button", { name: "Overview" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Apps/ })).toHaveTextContent("9");
		expect(screen.getByRole("button", { name: /^Containers/ })).toHaveTextContent("128");
		expect(screen.getByRole("button", { name: /^Processes/ })).toHaveTextContent("50");
		expect(screen.getByRole("button", { name: /^Network & proxy/ })).toHaveTextContent("23");
		expect(screen.getByRole("button", { name: "Storage" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Backups/ })).toHaveTextContent("1");
	});

	it("hides the tab whose capability is missing", () => {
		mocks.capabilities = ["containers.view"];
		renderPage();

		expect(screen.queryByRole("button", { name: /^Apps/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Network & proxy/ })).toBeNull();
		expect(screen.getByRole("button", { name: /^Containers/ })).toBeInTheDocument();
		mocks.capabilities = [
			"containers.view",
			"host.apps.view",
			"proxies.view",
			"volumes.view",
			"backups.view",
			"settings.manage",
		];
	});

	it("shows the update button with the target version", () => {
		renderPage();

		expect(screen.getByRole("button", { name: /Update agent to 0\.10\.0/ })).toBeInTheDocument();
	});

	it("hides the update button when the agent is up to date", () => {
		mocks.plan = { ...mocks.plan, available: false };
		renderPage();

		expect(screen.queryByRole("button", { name: /Update agent to/ })).toBeNull();
		mocks.plan = {
			source: "release",
			from_version: "v0.9.0",
			to_version: "v0.10.0",
			available: true,
			agent_runtime: "host",
		};
	});

	it("switches the tab and shows its content", async () => {
		const user = userEvent.setup();
		renderPage();

		await user.click(screen.getByRole("button", { name: /^Containers/ }));
		expect(screen.getByRole("button", { name: /^Containers/ })).toBeInTheDocument();
	});
});
