import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OverviewData, OverviewSourceState } from "@/hooks/use-overview";
import type { OverviewCounts, SetupStep, UpNextItem } from "@/lib/overview";
import type { ServerRecord } from "@/types/pocketbase";
import { useTriggerBackup } from "@/hooks/use-backups";
import { useHasCapability } from "@/hooks/use-permissions";
import { useOverview } from "@/hooks/use-overview";

vi.mock("@/hooks/use-overview", () => ({ useOverview: vi.fn() }));
vi.mock("@/hooks/use-backups", () => ({
	useTriggerBackup: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: vi.fn(() => true),
	useCapabilities: vi.fn(() => [
		"servers.manage",
		"notifications.manage",
		"alerts.view",
		"users.manage",
		"alerts.manage",
		"backups.manage",
		"backups.view",
		"health.view",
		"servers.view",
		"events.view",
	]),
	useIsSuperuser: vi.fn(() => false),
	hasCapability: vi.fn(() => true),
}));

import DashboardPage from "../dashboard";

const LOADED: OverviewSourceState = { pending: false, error: false };
const LOADING: OverviewSourceState = { pending: true, error: false };

const server = {
	id: "s1",
	name: "alpha",
	status: "online",
	os: "linux",
	arch: "amd64",
	agent_version: "0.10.0",
	orchestrator: "docker",
	last_seen: new Date(2026, 10, 30, 14, 2).toISOString(),
	current_cpu: 42,
	current_ram: 55,
	current_disk: 61,
	uptime_seconds: 90_061,
} as ServerRecord;

const steps: SetupStep[] = [
	{
		id: "server",
		title: "Connect a server",
		description: "Everything else builds on it",
		summary: "1 server connected",
		href: "/servers/create",
		capabilities: ["servers.manage"],
		status: "done",
	},
	{
		id: "channel",
		title: "Add a notification channel",
		description: "Slack, Discord, Telegram, email and more",
		summary: "",
		href: "/alerts",
		capabilities: ["notifications.manage", "alerts.view"],
		status: "pending",
	},
	{
		id: "team",
		title: "Invite your team",
		description: "Add users and pick their groups",
		summary: "",
		href: "/users",
		capabilities: ["users.manage"],
		status: "pending",
	},
	{
		id: "alerts",
		title: "Create alert rules",
		description: "After a server is connected",
		summary: "",
		href: "/alerts",
		capabilities: ["alerts.manage"],
		status: "pending",
	},
	{
		id: "backups",
		title: "Schedule backups",
		description: "Needs a server and backup storage",
		summary: "",
		href: "/backups",
		capabilities: ["backups.manage"],
		status: "pending",
	},
];

const upNext: UpNextItem[] = [
	{
		id: "policy-p1",
		kind: "backup",
		title: "data backup",
		meta: "alpha · Daily at 02:00 · keeps 7 days",
		at: new Date(Date.now() + 3_600_000),
		clock: "10:00",
		eta: "1h",
		policyId: "p1",
		serverId: "s1",
	},
];

function counts(overrides: Partial<OverviewCounts> = {}): OverviewCounts {
	return {
		servers: { total: 1, online: 1, notOnline: [], capped: false },
		containers: { total: 9, running: 8, stopped: 1, byServer: { s1: 9 }, offline: null },
		alerts: { firing: 0, servers: 0, unresolved: 0, capped: false },
		backups: { total: 4, succeeded: 4, failed: 0, capped: false, next: upNext[0] },
		...overrides,
	};
}

function overviewData(overrides: Partial<OverviewData> = {}): OverviewData {
	const refetch = {
		servers: vi.fn(),
		containers: vi.fn(),
		alerts: vi.fn(),
		health: vi.fn(),
		events: vi.fn(),
		backups: vi.fn(),
		policies: vi.fn(),
		blackouts: vi.fn(),
	};
	return {
		range: "24h",
		servers: [server],
		containerSummary: {
			total: 9,
			running: 8,
			stopped: 1,
			by_server: { s1: 9 },
			server_by_container: {},
		},
		alerts: [],
		healthChecks: [],
		events: [],
		backups: [],
		policies: [],
		blackouts: [],
		channels: [],
		users: [],
		counts: counts(),
		attention: [],
		upNext,
		invalidSchedules: 0,
		setup: steps,
		setupReady: true,
		failures: { attention: [], upNext: [] },
		sources: {
			servers: LOADED,
			containers: LOADED,
			alerts: LOADED,
			health: LOADED,
			events: LOADED,
			backups: LOADED,
			policies: LOADED,
			blackouts: LOADED,
		},
		refetch,
		staleAt: null,
		refetchAll: vi.fn(),
		refetchAttention: vi.fn(),
		refetchUpNext: vi.fn(),
		...overrides,
	};
}

function renderPage() {
	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={queryClient}>
			<MemoryRouter>
				<DashboardPage />
			</MemoryRouter>
		</QueryClientProvider>,
	);
}

describe("DashboardPage", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 10, 30, 18, 12));
		localStorage.clear();
		vi.clearAllMocks();
		vi.mocked(useHasCapability).mockReturnValue(true);
		vi.mocked(useTriggerBackup).mockReturnValue({
			mutate: vi.fn(),
			isPending: false,
		} as never);
		vi.mocked(useOverview).mockReturnValue(overviewData());
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("renders the overview with all sections", () => {
		renderPage();

		expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
		expect(screen.getAllByText("All clear").length).toBeGreaterThan(0);
		expect(screen.getByText("Needs attention")).toBeInTheDocument();
		expect(screen.getByText("Servers")).toBeInTheDocument();
		expect(screen.getByText("Activity")).toBeInTheDocument();
		expect(screen.getByText("Up next")).toBeInTheDocument();
		expect(screen.getByText("Finish setting up your fleet")).toBeInTheDocument();
	});

	it("renders the first run when there are no servers", () => {
		vi.mocked(useOverview).mockReturnValue(overviewData({ servers: [] }));

		renderPage();

		expect(screen.getByText("Connect your first server")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Add server" })).toBeInTheDocument();
		expect(screen.queryByText("Servers online")).not.toBeInTheDocument();
	});

	it("derives the first-run checklist progress", () => {
		vi.mocked(useOverview).mockReturnValue(overviewData({ servers: [] }));

		renderPage();

		expect(screen.getByText("1 of 5")).toBeInTheDocument();
	});

	it("shows the checklist skeleton while a core source loads and hides it on error", () => {
		vi.mocked(useOverview).mockReturnValue(
			overviewData({
				sources: { ...overviewData().sources, policies: LOADING },
				setupReady: false,
			}),
		);

		const { container, unmount } = renderPage();

		expect(screen.queryByText("Finish setting up your fleet")).not.toBeInTheDocument();
		expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
		unmount();

		vi.mocked(useOverview).mockReturnValue(
			overviewData({
				sources: { ...overviewData().sources, policies: { pending: false, error: true } },
				setupReady: false,
			}),
		);
		renderPage();

		expect(screen.queryByText("Finish setting up your fleet")).not.toBeInTheDocument();
	});

	it("shows skeletons while the servers load", () => {
		vi.mocked(useOverview).mockReturnValue(
			overviewData({
				servers: [],
				sources: { ...overviewData().sources, servers: LOADING },
			}),
		);

		const { container } = renderPage();

		expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
		expect(screen.queryByText("Connect your first server")).not.toBeInTheDocument();
	});

	it("keeps the sections loading until every source settles", () => {
		vi.mocked(useOverview).mockReturnValue(
			overviewData({
				sources: {
					...overviewData().sources,
					backups: LOADING,
					blackouts: LOADING,
				},
			}),
		);

		renderPage();

		expect(screen.getByRole("status", { name: "Loading attention items" })).toBeInTheDocument();
		expect(
			screen.queryByText("No firing alerts, failing health checks or failed backups right now."),
		).not.toBeInTheDocument();
		expect(screen.getByRole("status", { name: "Loading the schedule" })).toBeInTheDocument();
		expect(
			screen.queryByText("No backup schedules or maintenance windows in the next 7 days."),
		).not.toBeInTheDocument();
	});

	it("marks the offline server in the KPI and the table", () => {
		const offline = {
			...server,
			status: "offline",
			last_seen: new Date(2026, 10, 30, 14, 2).toISOString(),
		} as ServerRecord;
		vi.mocked(useOverview).mockReturnValue(
			overviewData({
				servers: [offline],
				counts: counts({ servers: { total: 1, online: 0, notOnline: [offline], capped: false } }),
			}),
		);

		renderPage();

		expect(screen.getByText("alpha offline since 14:02")).toBeInTheDocument();
		expect(screen.getByText("since 14:02")).toBeInTheDocument();
	});

	it("shows the partial banner and retries the attention sources", async () => {
		const user = userEvent.setup();
		const data = overviewData({
			failures: {
				attention: [{ source: "alerts", message: "Alert rules couldn't be checked" }],
				upNext: [],
			},
		});
		vi.mocked(useOverview).mockReturnValue(data);

		renderPage();

		expect(screen.getByText("Alert rules couldn't be checked")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(data.refetchAttention).toHaveBeenCalled();
	});

	it("shows the stale banner and the as-of meta", async () => {
		const user = userEvent.setup();
		const data = overviewData({ staleAt: new Date(2026, 10, 30, 14, 1).getTime() });
		vi.mocked(useOverview).mockReturnValue(data);

		renderPage();

		expect(screen.getByText(/Couldn't refresh · showing data from 14:01/)).toBeInTheDocument();
		expect(screen.getAllByText("as of 14:01")).toHaveLength(4);
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(data.refetchAll).toHaveBeenCalled();
	});

	it("changes the time range and re-queries with 7d", async () => {
		const user = userEvent.setup();
		renderPage();

		await user.click(screen.getByRole("button", { name: /Last 24 hours/ }));
		await user.click(screen.getByRole("menuitem", { name: "7 days" }));

		expect(useOverview).toHaveBeenLastCalledWith("7d");
	});

	it("does not show auto-update in Up next", () => {
		renderPage();
		expect(screen.queryByText(/auto-update/i)).not.toBeInTheDocument();
	});

	it("hides Add server without servers.manage", () => {
		vi.mocked(useHasCapability).mockImplementation(
			(capability: string) => capability !== "servers.manage",
		);

		renderPage();

		expect(screen.queryByRole("link", { name: /Add server/ })).not.toBeInTheDocument();
	});
});
