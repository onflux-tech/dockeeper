import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const fixtures = vi.hoisted(() => ({
	apps: [
		{
			id: "app1",
			collectionId: "host_apps",
			collectionName: "host_apps",
			created: "",
			updated: "",
			server: "srv1",
			source: "pm2" as const,
			name: "api-takeflow",
			unit: "",
			pm_id: "3",
			status: "running" as const,
			pids: [4122],
			ports: [3000],
			cpu_percent: 8.2,
			mem_bytes: 2048,
			disk_read_bytes: 0,
			disk_write_bytes: 0,
			restarts: 1,
			uptime_seconds: 3600,
			user: "root",
			cwd: "/srv/api",
			exec_path: "/srv/api/index.js",
			log_path: "",
			last_seen: "",
		},
	],
	servers: [
		{
			id: "srv1",
			collectionId: "servers",
			collectionName: "servers",
			created: "",
			updated: "",
			name: "TakeFlow PROD",
			hostname: "takeflow",
			ip_address: "10.0.4.21",
			status: "online" as const,
			view_scope: "auto" as const,
			orchestrator: "docker" as const,
			os: "linux",
			arch: "amd64",
			agent_version: "0.10.0",
			docker_version: "27.3.1",
			last_seen: "",
		},
		{
			id: "srv2",
			collectionId: "servers",
			collectionName: "servers",
			created: "",
			updated: "",
			name: "Automatus",
			hostname: "automatus",
			ip_address: "10.0.4.22",
			status: "online" as const,
			view_scope: "docker" as const,
			orchestrator: "docker" as const,
			os: "linux",
			arch: "amd64",
			agent_version: "0.10.0",
			docker_version: "27.3.1",
			last_seen: "",
		},
	],
	healthChecks: [
		{
			id: "hc1",
			collectionId: "health_checks",
			collectionName: "health_checks",
			created: "",
			updated: "",
			name: "api-takeflow http",
			container: "",
			server: "srv1",
			target_type: "host_app" as const,
			app_source: "pm2" as const,
			app_name: "api-takeflow",
			check_type: "http" as const,
			host: "localhost",
			scheme: "http" as const,
			method: "GET",
			url_path: "/health",
			port: 3000,
			expected_status: 200,
			expected_body: "",
			headers: null,
			tls_skip_verify: false,
			interval_seconds: 30,
			timeout_seconds: 5,
			failure_threshold: 3,
			success_threshold: 1,
			auto_restart: false,
			max_restarts: 3,
			restart_window_minutes: 60,
			enabled: true,
			status: "healthy" as const,
			consecutive_failures: 0,
			consecutive_successes: 2,
			last_check_at: "",
			next_check_at: "",
		},
	],
	caps: new Set([
		"servers.view",
		"servers.manage",
		"containers.view",
		"host.apps.view",
		"host.apps.manage",
		"images.view",
		"health.view",
		"backups.view",
	]),
}));

const mockUseServers = vi.fn<
	(...args: unknown[]) => { data: typeof fixtures.servers; isLoading: boolean }
>(() => ({ data: fixtures.servers, isLoading: false }));
const mockIsSuperuser = vi.fn(() => true);
const mockUseRealtime = vi.fn();

vi.mock("@/hooks/use-servers", () => ({
	useServers: (...args: unknown[]) => mockUseServers(...args),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => fixtures.caps.has(cap),
	useIsSuperuser: () => mockIsSuperuser(),
}));

vi.mock("@/hooks/use-containers", () => ({
	useContainerSummary: () => ({ data: { total: 10 } }),
}));

vi.mock("@/hooks/use-images", () => ({
	useImagesList: () => ({ data: [] }),
}));

vi.mock("@/hooks/use-health-checks", () => ({
	useHealthChecks: () => ({ data: fixtures.healthChecks }),
	useHealthCheckLogs: () => ({ data: { items: [], total_items: 0, page: 1, per_page: 30 } }),
	useTriggerHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useCreateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupPolicies: () => ({ data: [] }),
	useBackupRecords: () => ({ data: [] }),
	useTriggerBackup: () => ({ mutate: vi.fn(), isPending: false }),
	useRestoreBackup: () => ({ mutate: vi.fn(), isPending: false }),
	useCreatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-host-inventory", () => ({
	useHostProcesses: () => ({ data: [] }),
}));

vi.mock("@/hooks/use-host-app-metrics", () => ({
	useHostAppMetrics: () => ({
		points: [],
		truncated: false,
		isLoading: false,
		isPending: false,
		isError: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		if (name === "host_apps") {
			return {
				data: { items: fixtures.apps, totalItems: fixtures.apps.length, totalPages: 1 },
				isLoading: false,
				isError: false,
				refetch: vi.fn(),
			};
		}
		return { data: { items: [], totalItems: 0, totalPages: 0 }, isLoading: false };
	},
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: (...args: unknown[]) => mockUseRealtime(...args),
}));

import AppsPage from "../apps";

describe("AppsPage", () => {
	beforeEach(() => {
		mockUseServers.mockClear();
		mockUseRealtime.mockClear();
		mockIsSuperuser.mockReturnValue(true);
	});

	it.each([{ superuser: false }, { superuser: true }])(
		"polls the servers because it has no server realtime, superuser $superuser",
		({ superuser }) => {
			mockIsSuperuser.mockReturnValue(superuser);
			const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
			render(
				<QueryClientProvider client={queryClient}>
					<MemoryRouter>
						<AppsPage />
					</MemoryRouter>
				</QueryClientProvider>,
			);

			expect(mockUseServers).toHaveBeenCalledWith(true, 15_000);
		},
	);

	it("renders FleetTabs, docker-only notice, health status and opens AppSheet on row click", () => {
		const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		render(
			<QueryClientProvider client={queryClient}>
				<MemoryRouter>
					<AppsPage />
				</MemoryRouter>
			</QueryClientProvider>,
		);

		expect(mockUseServers).toHaveBeenCalled();
		expect(mockUseRealtime).not.toHaveBeenCalledWith("servers", expect.anything());
		expect(screen.getByText("api-takeflow")).toBeInTheDocument();
		expect(screen.getByText("TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("3000/tcp")).toBeInTheDocument();
		expect(screen.getByText("healthy · http")).toBeInTheDocument();
		expect(
			screen.getByText(/Automatus is set to Docker only, so its apps aren't listed here/i),
		).toBeInTheDocument();

		fireEvent.click(screen.getByText("api-takeflow"));
		expect(screen.getByRole("button", { name: "Overview" })).toBeInTheDocument();
	});
});
