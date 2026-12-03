import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppSheet } from "../app-sheet";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	HealthCheckRecord,
	HostAppRecord,
	HostProcessRecord,
} from "@/types/pocketbase";

const mockHostAction = vi.fn();
const mockTriggerBackup = vi.fn();
const mockTriggerHealthCheck = vi.fn();
let mockCaps = new Set([
	"host.apps.view",
	"host.apps.manage",
	"health.view",
	"health.manage",
	"backups.view",
	"backups.manage",
]);

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => mockCaps.has(cap),
	useIsSuperuser: () => true,
}));

vi.mock("@/hooks/use-host-actions", () => ({
	useHostAction: () => ({ mutate: mockHostAction, isPending: false }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useTriggerBackup: () => ({ mutate: mockTriggerBackup, isPending: false }),
	useRestoreBackup: () => ({ mutate: vi.fn(), isPending: false }),
	useCreatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-health-checks", () => ({
	useHealthCheckLogs: () => ({
		data: {
			items: [
				{
					id: "log1",
					collectionId: "health_check_logs",
					collectionName: "health_check_logs",
					created: "",
					updated: "",
					check: "hc1",
					status_code: 200,
					response_time_ms: 41,
					success: true,
					error: "",
					checked_at: "2026-12-01T16:44:30Z",
				},
			],
			total_items: 1,
			page: 1,
			per_page: 30,
		},
	}),
	useTriggerHealthCheck: () => ({ mutate: mockTriggerHealthCheck, isPending: false }),
	useCreateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
}));

const metricsState = vi.hoisted(() => ({ isError: false }));

vi.mock("@/hooks/use-host-app-metrics", () => ({
	useHostAppMetrics: () => ({
		points: metricsState.isError
			? []
			: [
					{
						timestamp: "2026-12-01T11:30:00Z",
						cpu_percent: 0.4,
						mem_bytes: 96 * 1024 * 1024,
						restarts: 2,
					},
					{
						timestamp: "2026-12-01T11:45:00Z",
						cpu_percent: 0.3,
						mem_bytes: 98 * 1024 * 1024,
						restarts: 4,
					},
				],
		truncated: false,
		isLoading: false,
		isPending: false,
		isError: metricsState.isError,
		refetch: vi.fn(),
	}),
}));

const app1: HostAppRecord = {
	id: "app1",
	collectionId: "host_apps",
	collectionName: "host_apps",
	created: "",
	updated: "",
	server: "srv1",
	source: "pm2",
	name: "webhook-relay",
	unit: "",
	pm_id: "0",
	status: "running",
	pids: [48211, 48230],
	ports: [8787],
	cpu_percent: 0.3,
	mem_bytes: 96 * 1024 * 1024,
	disk_read_bytes: 1200,
	disk_write_bytes: 340,
	restarts: 14,
	uptime_seconds: 8040,
	user: "deploy",
	cwd: "/srv/webhook-relay",
	exec_path: "node dist/server.js",
	log_path: "/home/deploy/.pm2/logs/webhook-relay-out.log",
	last_seen: "2026-12-01T12:00:00Z",
};

const app2: HostAppRecord = {
	...app1,
	id: "app2",
	source: "systemd",
	name: "ssh.service",
	unit: "ssh.service",
	pm_id: "",
	pids: [101],
	ports: [22],
	restarts: 0,
	log_path: "",
};

const processes: HostProcessRecord[] = [
	{
		id: "proc1",
		collectionId: "host_processes",
		collectionName: "host_processes",
		created: "",
		updated: "",
		server: "srv1",
		pid: 48211,
		name: "node",
		app: "webhook-relay",
		cpu_percent: 0.3,
		mem_bytes: 82 * 1024 * 1024,
		threads: 11,
		last_seen: "2026-12-01T12:00:00Z",
	},
];

const healthChecks: HealthCheckRecord[] = [
	{
		id: "hc1",
		collectionId: "health_checks",
		collectionName: "health_checks",
		created: "",
		updated: "",
		name: "webhook-relay http",
		container: "",
		server: "srv1",
		target_type: "host_app",
		app_source: "pm2",
		app_name: "webhook-relay",
		check_type: "http",
		host: "localhost",
		scheme: "http",
		method: "GET",
		url_path: "/health",
		port: 8787,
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
		consecutive_successes: 3,
		last_check_at: "2026-12-01T16:44:30Z",
		next_check_at: "2026-12-01T16:45:00Z",
		last_success_ms: 0,
		last_status_code: 0,
	},
];

const backupPolicies: BackupPolicyRecord[] = [
	{
		id: "pol1",
		collectionId: "backup_policies",
		collectionName: "backup_policies",
		created: "",
		updated: "",
		volume: "",
		server: "srv1",
		target_type: "host_app",
		app_source: "pm2",
		app_name: "webhook-relay",
		paths: ["/srv/webhook-relay/data"],
		exclude: ["*.log"],
		max_bytes: 20 * 1024 * 1024 * 1024,
		schedule: "0 4 * * *",
		retention_days: 14,
		s3_bucket: "dockeeper-backups",
		s3_prefix: "webhook-relay/",
		enabled: true,
	},
];

const backupRecords: BackupRecordRecord[] = [
	{
		id: "rec1",
		collectionId: "backup_records",
		collectionName: "backup_records",
		created: "",
		updated: "",
		policy: "pol1",
		volume_name: "",
		server: "srv1",
		target_type: "host_app",
		app_source: "pm2",
		app_name: "webhook-relay",
		target_label: "webhook-relay",
		manifest: { checksum: "3f9a11220c21" },
		s3_key: "webhook-relay/ok.tar.gz",
		size: 12 * 1024 * 1024,
		status: "success",
		started_at: "2026-12-01T04:01:00Z",
		completed_at: "2026-12-01T04:01:09Z",
		error: "",
	},
];

function renderSheet(props: Partial<Parameters<typeof AppSheet>[0]> = {}) {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={qc}>
			<MemoryRouter>
				<AppSheet
					open
					onOpenChange={vi.fn()}
					apps={[app1, app2]}
					selectedApp={app1}
					onSelectApp={vi.fn()}
					serverNameMap={new Map([["srv1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["srv1", true]])}
					processes={processes}
					healthChecks={healthChecks}
					backupPolicies={backupPolicies}
					backupRecords={backupRecords}
					{...props}
				/>
			</MemoryRouter>
		</QueryClientProvider>,
	);
}

function OpenableSheet() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open webhook-relay
			</button>
			<AppSheet
				open={open}
				onOpenChange={setOpen}
				apps={[app1]}
				selectedApp={app1}
				onSelectApp={vi.fn()}
				serverNameMap={new Map([["srv1", "TakeFlow PROD"]])}
				serverOnlineMap={new Map([["srv1", true]])}
				processes={processes}
				healthChecks={healthChecks}
				backupPolicies={backupPolicies}
				backupRecords={backupRecords}
			/>
		</>
	);
}

describe("AppSheet", () => {
	beforeEach(() => {
		metricsState.isError = false;
		mockHostAction.mockReset();
		mockTriggerBackup.mockReset();
		mockTriggerHealthCheck.mockReset();
		mockCaps = new Set([
			"host.apps.view",
			"host.apps.manage",
			"health.view",
			"health.manage",
			"backups.view",
			"backups.manage",
		]);
	});

	it("gives the focus back to what opened it", async () => {
		const user = userEvent.setup();
		render(
			<QueryClientProvider client={new QueryClient()}>
				<MemoryRouter>
					<OpenableSheet />
				</MemoryRouter>
			</QueryClientProvider>,
		);

		await user.click(screen.getByRole("button", { name: "Open webhook-relay" }));
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("button", { name: "Open webhook-relay" })).toHaveFocus();
	});

	it("renders Overview, Processes, Metrics, Health and Backups tabs", () => {
		renderSheet();

		expect(screen.getByText("/home/deploy/.pm2/logs/webhook-relay-out.log")).toBeInTheDocument();
		expect(screen.getByText(/14 restarts in the last 24 hours/i)).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /Processes/i }));
		expect(screen.getByText("Outside the host's top 50")).toBeInTheDocument();
		expect(screen.getByText("See all host processes")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /Metrics/i }));
		expect(screen.getByText("Restarts per hour")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /Health/i }));
		expect(screen.getByText("webhook-relay http")).toBeInTheDocument();
		expect(screen.getByText("RECENT RESULTS")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /Backups/i }));
		expect(screen.getAllByText("Daily at 04:00").length).toBeGreaterThan(0);
		fireEvent.click(screen.getByRole("button", { name: /^Restore$/i }));
		expect(screen.getByText("Restore webhook-relay?")).toBeInTheDocument();
	});

	it("does not report a restart count when the metrics query failed", () => {
		metricsState.isError = true;
		renderSheet();

		expect(screen.getByText("Restarts").parentElement).toHaveTextContent("—");
		expect(screen.getByText("Restarts").nextElementSibling).not.toHaveClass("text-amber-400");
		expect(screen.queryByText(/\d+ today/)).not.toBeInTheDocument();
	});

	it("steps to next app and renders offline & removed states", () => {
		const onSelectApp = vi.fn();
		const { rerender } = renderSheet({ onSelectApp });

		fireEvent.click(screen.getByRole("button", { name: "Next app" }));
		expect(onSelectApp).toHaveBeenCalledWith(app2);

		const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		rerender(
			<QueryClientProvider client={qc}>
				<MemoryRouter>
					<AppSheet
						open
						onOpenChange={vi.fn()}
						apps={[app1, app2]}
						selectedApp={app1}
						onSelectApp={onSelectApp}
						serverNameMap={new Map([["srv1", "TakeFlow PROD"]])}
						serverOnlineMap={new Map([["srv1", false]])}
						processes={processes}
						healthChecks={healthChecks}
						backupPolicies={backupPolicies}
						backupRecords={backupRecords}
					/>
				</MemoryRouter>
			</QueryClientProvider>,
		);
		expect(screen.getByText(/TakeFlow PROD is offline/i)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Restart" })).toBeDisabled();

		rerender(
			<QueryClientProvider client={qc}>
				<MemoryRouter>
					<AppSheet
						open
						onOpenChange={vi.fn()}
						apps={[app2]}
						selectedApp={app1}
						onSelectApp={onSelectApp}
						serverNameMap={new Map([["srv1", "TakeFlow PROD"]])}
						serverOnlineMap={new Map([["srv1", true]])}
						processes={processes}
						healthChecks={healthChecks}
						backupPolicies={backupPolicies}
						backupRecords={backupRecords}
					/>
				</MemoryRouter>
			</QueryClientProvider>,
		);
		expect(screen.getByText("webhook-relay was removed")).toBeInTheDocument();
	});
});
