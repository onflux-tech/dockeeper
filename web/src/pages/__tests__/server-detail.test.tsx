import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";

const mocks = vi.hoisted(() => ({
	status: "online",
	agentVersion: "v0.9.0",
	orchestrator: "docker",
	viewScope: "auto",
	canViewHostApps: true,
	isSuperuser: false,
	settingsPending: false,
	containersError: false,
	realtimeCalls: [] as Array<{ name: string; debounceMs?: number; enabled?: boolean }>,
	metricsEnabledCalls: [] as Array<boolean | undefined>,
	capabilities: [
		"servers.view",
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
	backupPolicies: [] as { id: string; server: string; enabled: boolean; schedule?: string }[],
	backupPoliciesError: false,
	backupPoliciesUndefined: false,
	backupRecords: [
		{ id: "b1", status: "failed", volume_name: "data", policy: "p1", started_at: "" },
		{ id: "b2", status: "success", volume_name: "data", policy: "p1", started_at: "" },
	],
	backupRecordsError: false,
	volumesError: false,
	volumesUndefined: false,
	imagesError: false,
	imagesUndefined: false,
	hostApps: [] as { id: string; name: string; source: string; status: string; ports?: number[] }[],
	hostAppsHasData: true,
	hostAppsTotal: undefined as number | undefined,
	hostProcesses: [] as { id: string; pid: number; name: string }[],
	containersItems: [] as { id: string; name: string; status: string; server: string }[],
	containersTotal: 50,
	proxyInstances: { items: [], totalItems: 0 } as { items: unknown[]; totalItems: number },
	proxyRoutes: { items: [], totalItems: 23 } as { items: unknown[]; totalItems: number },
	proxyInstancesError: false,
	proxyRoutesError: false,
	proxyRoutesRefetching: false,
	proxyRoutesLoading: false,
	proxyCalls: [] as Array<Record<string, unknown>>,
	proxyRefetch: vi.fn(),
	healthChecks: [] as unknown[] | undefined,
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [
			{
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
		],
		isLoading: false,
		isPending: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		if (name === "volumes") {
			return {
				data: mocks.volumesUndefined ? undefined : { items: [], totalItems: 0, totalPages: 1 },
				isLoading: false,
				isPending: false,
				isError: mocks.volumesError,
				refetch: vi.fn(),
			};
		}
		return {
			data: mocks.containersError
				? undefined
				: { items: mocks.containersItems, totalItems: mocks.containersTotal, totalPages: 1 },
			isLoading: false,
			isPending: false,
			isError: mocks.containersError,
			refetch: vi.fn(),
		};
	},
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: (name: string, debounceMs?: number, enabled?: boolean) => {
		mocks.realtimeCalls.push({ name, debounceMs, enabled });
	},
}));

vi.mock("@/hooks/use-server-metrics", () => ({
	useServerMetrics: (_id: string | undefined, _range: string, enabled?: boolean) => {
		mocks.metricsEnabledCalls.push(enabled);
		return {
			data: [],
			isLoading: false,
			isPending: false,
			isError: false,
			refetch: vi.fn(),
		};
	},
}));

vi.mock("@/hooks/use-host-inventory", () => ({
	useHostApps: () => ({
		data: mocks.hostApps,
		totalItems: mocks.hostAppsTotal ?? mocks.hostApps.length,
		hasData: mocks.hostAppsHasData,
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
	useHealthChecks: () => ({
		data: mocks.healthChecks,
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupPolicies: () => ({
		data: mocks.backupPoliciesUndefined ? undefined : mocks.backupPolicies,
		isPending: false,
		isError: mocks.backupPoliciesError,
		refetch: vi.fn(),
	}),
	useBackupRecords: () => ({
		data: mocks.backupRecordsError ? undefined : mocks.backupRecords,
		isPending: false,
		isError: mocks.backupRecordsError,
		refetch: vi.fn(),
	}),
	useTriggerBackup: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-proxies", () => ({
	useProxyInstances: (options: Record<string, unknown>) => {
		mocks.proxyCalls.push({ kind: "instances", ...options });
		return {
			data: mocks.proxyInstancesError ? undefined : mocks.proxyInstances,
			isPending: false,
			isError: mocks.proxyInstancesError,
			refetch: mocks.proxyRefetch,
		};
	},
	useProxyRoutes: (options: Record<string, unknown>) => {
		mocks.proxyCalls.push({ kind: "routes", ...options });
		if (mocks.proxyRoutesLoading) {
			return {
				data: undefined,
				isPending: true,
				isFetched: false,
				isError: false,
				refetch: mocks.proxyRefetch,
			};
		}
		if (mocks.proxyRoutesRefetching) {
			return {
				data: undefined,
				isPending: true,
				isFetched: true,
				isError: false,
				refetch: mocks.proxyRefetch,
			};
		}
		return {
			data: mocks.proxyRoutesError ? undefined : mocks.proxyRoutes,
			isPending: false,
			isError: mocks.proxyRoutesError,
			refetch: mocks.proxyRefetch,
		};
	},
}));

vi.mock("@/hooks/use-connectivity-history", () => ({
	useConnectivityHistory: () => ({ data: [], isError: false, isPending: false }),
}));

vi.mock("@/components/health-checks/health-check-dialog", () => ({
	HealthCheckDialog: () => null,
}));

vi.mock("@/hooks/use-images", () => ({
	useImagesList: () => ({
		data: mocks.imagesUndefined ? undefined : [],
		isPending: false,
		isError: mocks.imagesError,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) =>
		cap === "host.apps.view" ? mocks.canViewHostApps : mocks.capabilities.includes(cap),
	useCapabilities: () => mocks.capabilities,
	useIsSuperuser: () => mocks.isSuperuser,
}));

vi.mock("@/hooks/use-settings", () => ({
	useAgentUpdatePlan: () => ({ data: mocks.plan }),
	useBlackoutWindows: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
	useSettings: () => ({
		data: mocks.settingsPending ? undefined : [],
		isPending: mocks.settingsPending,
	}),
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
	ContainerTable: ({ serverNames }: { serverNames?: Record<string, string> }) => (
		<div data-testid="container-table" data-server-names={JSON.stringify(serverNames ?? null)} />
	),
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

function JumpToServer({ to }: { to: string }) {
	const navigate = useNavigate();
	return (
		<button type="button" onClick={() => navigate(to)}>
			jump to another server
		</button>
	);
}

function renderPage(initialEntry = "/servers/abc", jumpTo?: string) {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		<QueryClientProvider client={queryClient}>
			<TooltipProvider>
				<MemoryRouter initialEntries={[initialEntry]}>
					{jumpTo ? <JumpToServer to={jumpTo} /> : null}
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
		mocks.orchestrator = "docker";
		mocks.viewScope = "auto";
		mocks.isSuperuser = false;
		mocks.settingsPending = false;
		mocks.realtimeCalls = [];
		mocks.metricsEnabledCalls = [];
		mocks.capabilities = [
			"servers.view",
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
		mocks.hostAppsHasData = true;
		mocks.hostAppsTotal = undefined;
		mocks.hostProcesses = [];
		mocks.containersError = false;
		mocks.containersItems = [];
		mocks.containersTotal = 50;
		mocks.proxyInstances = { items: [], totalItems: 0 };
		mocks.proxyRoutes = { items: [], totalItems: 23 };
		mocks.proxyInstancesError = false;
		mocks.proxyRoutesError = false;
		mocks.proxyRoutesRefetching = false;
		mocks.proxyRoutesLoading = false;
		mocks.proxyCalls = [];
		mocks.proxyRefetch = vi.fn();
		mocks.healthChecks = [];
		mocks.backupPolicies = [];
		mocks.backupPoliciesError = false;
		mocks.backupPoliciesUndefined = false;
		mocks.backupRecords = [
			{ id: "b1", status: "failed", volume_name: "data", policy: "p1", started_at: "" },
			{ id: "b2", status: "success", volume_name: "data", policy: "p1", started_at: "" },
		];
		mocks.backupRecordsError = false;
		mocks.volumesError = false;
		mocks.volumesUndefined = false;
		mocks.imagesError = false;
		mocks.imagesUndefined = false;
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

	it("gives the container table the name of the server for the remove dialog", async () => {
		const user = userEvent.setup();
		renderPage();

		await user.click(screen.getByRole("button", { name: /^Containers/ }));

		expect(screen.getByTestId("container-table")).toHaveAttribute(
			"data-server-names",
			JSON.stringify({ abc: "srv" }),
		);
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

	it("falls back to overview when the active tab becomes hidden by viewScope", async () => {
		const user = userEvent.setup();
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		const makeUi = () => (
			<QueryClientProvider client={queryClient}>
				<TooltipProvider>
					<MemoryRouter initialEntries={["/servers/abc"]}>
						<Routes>
							<Route path="/servers/:id" element={<ServerDetailPage />} />
						</Routes>
					</MemoryRouter>
				</TooltipProvider>
			</QueryClientProvider>
		);
		const { rerender } = render(makeUi());

		await user.click(screen.getByRole("button", { name: /^Containers/ }));
		expect(screen.getByTestId("container-table")).toBeInTheDocument();

		mocks.viewScope = "server";
		rerender(makeUi());

		expect(screen.queryByRole("button", { name: /^Containers/ })).toBeNull();
		expect(screen.getByText("Resources")).toBeInTheDocument();
	});

	it("uses AND with undefined data on storage and backups errors and shows load title", async () => {
		const user = userEvent.setup();
		mocks.capabilities = [...mocks.capabilities, "images.view"];
		mocks.volumesError = true;
		mocks.volumesUndefined = true;
		mocks.imagesError = false;
		mocks.imagesUndefined = false;
		mocks.backupPolicies = [{ id: "p1", server: "abc", enabled: true, schedule: "0 2 * * *" }];
		mocks.backupRecordsError = true;
		mocks.backupPoliciesError = false;
		mocks.backupPoliciesUndefined = false;

		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		const makeUi = () => (
			<QueryClientProvider client={queryClient}>
				<TooltipProvider>
					<MemoryRouter initialEntries={["/servers/abc"]}>
						<Routes>
							<Route path="/servers/:id" element={<ServerDetailPage />} />
						</Routes>
					</MemoryRouter>
				</TooltipProvider>
			</QueryClientProvider>
		);
		const { rerender } = render(makeUi());

		await user.click(screen.getByRole("button", { name: /^Backups/ }));
		expect(screen.getByTestId("host-backups-card")).toBeInTheDocument();

		mocks.backupPoliciesError = true;
		mocks.backupPoliciesUndefined = true;
		rerender(makeUi());
		expect(screen.getByText("Couldn't load backups")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Storage" }));
		expect(screen.getByText("No volumes yet")).toBeInTheDocument();
		expect(screen.queryByText("Prune failed")).toBeNull();

		mocks.imagesError = true;
		mocks.imagesUndefined = true;
		rerender(makeUi());
		expect(screen.getByText("Couldn't load storage")).toBeInTheDocument();
		expect(screen.queryByText("Prune failed")).toBeNull();
	});

	it("opens the tab requested in the URL query and gates servers realtime by capability", () => {
		mocks.capabilities = ["servers.view", "containers.view"];
		renderPage("/servers/abc?tab=containers");

		expect(screen.getByTestId("container-table")).toBeInTheDocument();
		expect(mocks.realtimeCalls).toContainEqual({
			name: "servers",
			debounceMs: undefined,
			enabled: false,
		});
		expect(mocks.metricsEnabledCalls).toContain(true);
	});

	it("keeps backups tab in loading state while superuser settings are pending", () => {
		mocks.isSuperuser = true;
		mocks.settingsPending = true;
		mocks.backupPolicies = [];
		mocks.backupRecords = [];

		renderPage("/servers/abc?tab=backups");

		expect(screen.queryByText("No backup policies")).toBeNull();
		expect(screen.queryByText("S3 isn't configured")).toBeNull();
	});

	it("focuses container search on / shortcut and shows error state in Containers tab", async () => {
		const user = userEvent.setup();
		mocks.capabilities = ["servers.view", "containers.view"];
		mocks.containersError = false;
		const { rerender } = renderPage("/servers/abc?tab=containers");

		const searchInput = screen.getByPlaceholderText("Filter by name or image");
		await user.keyboard("/");
		expect(searchInput).toHaveFocus();

		mocks.containersError = true;
		rerender(
			<QueryClientProvider
				client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
			>
				<TooltipProvider>
					<MemoryRouter initialEntries={["/servers/abc?tab=containers"]}>
						<Routes>
							<Route path="/servers/:id" element={<ServerDetailPage />} />
						</Routes>
					</MemoryRouter>
				</TooltipProvider>
			</QueryClientProvider>,
		);

		expect(screen.getByText("Couldn't load containers")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
	});
	describe("network and proxy tab", () => {
		const instance = {
			id: "i1",
			server: "abc",
			kind: "nginx",
			source: "systemd",
			app: "nginx.service",
			version: "",
			config_path: "/etc/nginx/nginx.conf",
			admin_url: "",
			status: "healthy",
			app_state: "running",
			last_seen: new Date().toISOString(),
			routes_count: 1,
		};
		const route = {
			id: "r1",
			instance: "i1",
			server: "abc",
			name: "shop",
			hosts: ["shop.example.test"],
			paths: ["/"],
			upstreams: ["web-1:80"],
			tls: true,
			middlewares: [],
			status: "healthy",
			provider: "nginx",
		};
		const container = {
			id: "c1",
			server: "abc",
			name: "web-1",
			status: "running",
			ports: null,
			networks: null,
			compose_service: "",
		};

		function withRoutes() {
			mocks.proxyInstances = { items: [instance], totalItems: 1 };
			mocks.proxyRoutes = { items: [route], totalItems: 1 };
			mocks.containersItems = [container];
			mocks.containersTotal = 1;
		}

		it("renders the strip, the panel and the resolved upstream for a server with routes", () => {
			withRoutes();
			mocks.capabilities = [...mocks.capabilities, "health.view", "health.manage"];
			renderPage("/servers/abc?tab=network");

			expect(screen.getByRole("region", { name: "Connectivity" })).toBeInTheDocument();
			const table = screen.getByRole("table", { name: "Proxy routes" });
			expect(within(table).getByText("web-1")).not.toHaveClass("font-mono");
			expect(within(table).getByRole("button", { name: "Add check" })).toBeInTheDocument();
		});

		it("loads up to one hundred routes and instances and refreshes every minute", () => {
			withRoutes();
			renderPage("/servers/abc?tab=network");

			const calls = mocks.proxyCalls.filter((call) => call.perPage === 100);
			expect(new Set(calls.map((call) => call.kind))).toEqual(new Set(["instances", "routes"]));
			for (const call of calls) {
				expect(call).toMatchObject({ server: "abc", perPage: 100, refetchInterval: 60_000 });
			}
		});

		it("stays on the empty state, with the strip, when the server counts routes it did not return", () => {
			renderPage("/servers/abc?tab=network");

			expect(screen.getByText("No proxy detected")).toBeInTheDocument();
			expect(screen.getByRole("region", { name: "Connectivity" })).toBeInTheDocument();
		});

		it("shows the error state with the strip and retries both queries", async () => {
			const user = userEvent.setup();
			mocks.proxyInstancesError = true;
			mocks.proxyRoutesError = true;
			renderPage("/servers/abc?tab=network");

			expect(screen.getByText("Couldn't load proxy routes")).toBeInTheDocument();
			expect(screen.getByRole("region", { name: "Connectivity" })).toBeInTheDocument();
			await user.click(screen.getByRole("button", { name: "Retry" }));
			expect(mocks.proxyRefetch).toHaveBeenCalledTimes(2);
		});

		it("keeps the panel and warns when only the instances failed", () => {
			withRoutes();
			mocks.proxyInstancesError = true;
			renderPage("/servers/abc?tab=network");

			expect(screen.getByText("Some proxy data couldn't be loaded")).toBeInTheDocument();
			const row = within(screen.getByRole("table", { name: "Proxy routes" })).getAllByRole(
				"row",
			)[1];
			expect(within(row as HTMLElement).getByText("Unknown")).toBeInTheDocument();
		});

		it("keeps the tab on screen while a failed query without data is fetched again", () => {
			mocks.proxyInstances = { items: [instance], totalItems: 1 };
			mocks.proxyRoutesRefetching = true;
			renderPage("/servers/abc?tab=network");

			expect(screen.getByRole("region", { name: "Connectivity" })).toBeInTheDocument();
			expect(screen.getByText("Some proxy data couldn't be loaded")).toBeInTheDocument();
			expect(screen.getByText("Couldn't load the routes of these proxies")).toBeInTheDocument();
		});

		it("waits for the first load before saying there is no proxy", () => {
			mocks.proxyRoutesLoading = true;
			renderPage("/servers/abc?tab=network");

			expect(screen.queryByText("No proxy detected")).not.toBeInTheDocument();
			expect(screen.queryByRole("region", { name: "Connectivity" })).not.toBeInTheDocument();
		});

		it("starts the tab afresh on another server", async () => {
			const user = userEvent.setup();
			withRoutes();
			renderPage("/servers/abc?tab=network", "/servers/def?tab=network");
			const filter = () => screen.getByRole("textbox", { name: "Filter by host or upstream" });

			await user.type(filter(), "shop");
			await user.click(screen.getByRole("button", { name: "jump to another server" }));

			expect(filter()).toHaveValue("");
		});

		it("shows the offline state with the last known route status", () => {
			withRoutes();
			mocks.status = "offline";
			renderPage("/servers/abc?tab=network");

			expect(screen.queryByRole("region", { name: "Connectivity" })).not.toBeInTheDocument();
			expect(screen.getByText("Active")).toBeInTheDocument();
		});

		it("does not resolve upstreams against a truncated list of containers", () => {
			withRoutes();
			mocks.containersTotal = 600;
			renderPage("/servers/abc?tab=network");

			expect(within(screen.getByRole("table")).getByText("web-1:80")).toHaveClass("font-mono");
		});

		it("does not resolve host apps when the inventory could not be read", () => {
			mocks.proxyInstances = { items: [instance], totalItems: 1 };
			mocks.proxyRoutes = {
				items: [{ ...route, upstreams: ["127.0.0.1:8081"] }],
				totalItems: 1,
			};
			mocks.hostApps = [
				{ id: "h1", name: "api.service", source: "systemd", status: "running", ports: [8081] },
			];
			mocks.hostAppsHasData = false;
			renderPage("/servers/abc?tab=network");

			expect(within(screen.getByRole("table")).getByText("127.0.0.1:8081")).toHaveClass(
				"font-mono",
			);
		});

		it("does not resolve host apps from a truncated inventory", () => {
			mocks.proxyInstances = { items: [instance], totalItems: 1 };
			mocks.proxyRoutes = {
				items: [{ ...route, upstreams: ["127.0.0.1:8081"] }],
				totalItems: 1,
			};
			mocks.hostApps = [
				{ id: "h1", name: "api.service", source: "systemd", status: "running", ports: [8081] },
			];
			mocks.hostAppsTotal = 300;
			renderPage("/servers/abc?tab=network");

			expect(within(screen.getByRole("table")).getByText("127.0.0.1:8081")).toHaveClass(
				"font-mono",
			);
		});

		it("keeps the instances and explains the missing routes when only the routes failed", () => {
			mocks.proxyInstances = { items: [instance], totalItems: 1 };
			mocks.proxyRoutesError = true;
			renderPage("/servers/abc?tab=network");

			expect(screen.getByText("Some proxy data couldn't be loaded")).toBeInTheDocument();
			expect(screen.getByText("Couldn't load the routes of these proxies")).toBeInTheDocument();
		});

		it("resolves host apps once the inventory is known", () => {
			mocks.proxyInstances = { items: [instance], totalItems: 1 };
			mocks.proxyRoutes = {
				items: [{ ...route, upstreams: ["127.0.0.1:8081"] }],
				totalItems: 1,
			};
			mocks.hostApps = [
				{ id: "h1", name: "api.service", source: "systemd", status: "running", ports: [8081] },
			];
			renderPage("/servers/abc?tab=network");

			expect(within(screen.getByRole("table")).getByText("api")).toBeInTheDocument();
			expect(within(screen.getByRole("table")).getByText(":8081")).toHaveClass("font-mono");
		});

		it("shows no check state without the health checks", () => {
			withRoutes();
			mocks.healthChecks = undefined;
			mocks.capabilities = [...mocks.capabilities, "health.view", "health.manage"];
			renderPage("/servers/abc?tab=network");

			const table = screen.getByRole("table", { name: "Proxy routes" });
			expect(within(table).queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
			expect(within(table).getByTitle("Health checks unavailable")).toBeInTheDocument();
		});
	});
});
