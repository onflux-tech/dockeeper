import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HostAppsTable } from "../host-apps-table";
import type { HealthCheckRecord, HostAppRecord } from "@/types/pocketbase";

const mockCaps = new Set(["host.apps.view", "host.apps.manage", "health.manage", "backups.manage"]);

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => mockCaps.has(cap),
}));

vi.mock("@/hooks/use-host-actions", () => ({
	useHostAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useTriggerBackup: () => ({ mutate: vi.fn(), isPending: false }),
	useCreatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({ data: { items: [] }, isLoading: false }),
}));

const appFixture: HostAppRecord = {
	id: "app1",
	collectionId: "host_apps",
	collectionName: "host_apps",
	created: "",
	updated: "",
	server: "srv1",
	source: "systemd",
	name: "nginx.service",
	unit: "nginx.service",
	pm_id: "",
	status: "running",
	pids: [42],
	ports: [80, 443],
	cpu_percent: 1.2,
	mem_bytes: 2048,
	disk_read_bytes: 0,
	disk_write_bytes: 0,
	restarts: 0,
	uptime_seconds: 100,
	user: "root",
	cwd: "/",
	exec_path: "/usr/sbin/nginx",
	log_path: "",
	last_seen: "",
};

const processApp: HostAppRecord = {
	...appFixture,
	id: "app2",
	source: "process",
	name: "backup-exporter",
	unit: "",
	ports: [9900],
	exec_path: "python3 /opt/exporter/main.py",
};

const healthCheck: HealthCheckRecord = {
	id: "hc1",
	collectionId: "health_checks",
	collectionName: "health_checks",
	created: "",
	updated: "",
	name: "nginx http",
	container: "",
	server: "srv1",
	target_type: "host_app",
	app_source: "systemd",
	app_name: "nginx.service",
	check_type: "http",
	host: "127.0.0.1",
	scheme: "http",
	method: "GET",
	url_path: "/",
	port: 80,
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
	status: "healthy",
	consecutive_failures: 0,
	consecutive_successes: 1,
	last_check_at: "",
	next_check_at: "",
	last_success_ms: 0,
	last_status_code: 0,
};

function renderTable(ui: React.ReactElement) {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("HostAppsTable", () => {
	beforeEach(() => {
		mockCaps.clear();
		mockCaps.add("host.apps.view");
		mockCaps.add("host.apps.manage");
		mockCaps.add("health.manage");
		mockCaps.add("backups.manage");
	});

	it("renders an app row with health check status, ports and read-only badge", () => {
		const onSelectApp = vi.fn();
		renderTable(
			<HostAppsTable
				apps={[appFixture, processApp]}
				isLoading={false}
				serverID="srv1"
				serverOnline
				healthChecks={[healthCheck]}
				onSelectApp={onSelectApp}
			/>,
		);
		expect(screen.getAllByText("nginx.service").length).toBeGreaterThan(0);
		expect(screen.getByText("80/tcp +1")).toBeInTheDocument();
		expect(screen.getByText("healthy · http")).toBeInTheDocument();
		expect(screen.getByText("read-only")).toBeInTheDocument();

		fireEvent.click(screen.getByText("backup-exporter"));
		expect(onSelectApp).toHaveBeenCalledWith(processApp, [appFixture, processApp]);
	});

	it("filters by source and search query", () => {
		renderTable(<HostAppsTable apps={[appFixture, processApp]} isLoading={false} />);

		fireEvent.click(screen.getByRole("button", { name: /^process\s*1$/i }));
		expect(screen.queryByText("nginx.service")).not.toBeInTheDocument();
		expect(screen.getByText("backup-exporter")).toBeInTheDocument();

		fireEvent.change(screen.getByPlaceholderText("Filter by name or unit"), {
			target: { value: "missing" },
		});
		expect(screen.getByText("No applications match your filters.")).toBeInTheDocument();
	});

	it("renders the empty state", () => {
		renderTable(<HostAppsTable apps={[]} isLoading={false} />);
		expect(screen.getByText("No applications reported.")).toBeInTheDocument();
	});

	it("limits rows and shows the total when a limit is set", () => {
		const apps = Array.from({ length: 8 }, (_, index) => ({
			...appFixture,
			id: `app${index}`,
			name: `app-${index}.service`,
		}));
		renderTable(<HostAppsTable apps={apps} isLoading={false} limit={6} />);

		expect(screen.getByText("app-5.service")).toBeInTheDocument();
		expect(screen.queryByText("app-6.service")).not.toBeInTheDocument();
		expect(screen.getByText("Showing 6 of 8")).toBeInTheDocument();
	});
});
