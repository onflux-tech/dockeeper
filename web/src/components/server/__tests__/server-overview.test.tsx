import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { MetricPoint } from "@/hooks/use-server-metrics";
import type {
	AlertRuleRecord,
	BackupPolicyRecord,
	BackupRecordRecord,
	BlackoutWindowRecord,
	ContainerRecord,
	HealthCheckRecord,
	HostAppRecord,
	ServerRecord,
} from "@/types/pocketbase";
import { ServerOverview } from "../server-overview";

vi.mock("@/hooks/use-host-actions", () => ({
	useHostAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/components/server/host-actions-menu", () => ({
	HostActionsMenu: () => <button type="button">Actions</button>,
}));

vi.mock("@/components/server/edit-server-dialog", () => ({
	EditServerDialog: (props: Record<string, unknown>) =>
		props.open ? <div data-testid="edit-server-dialog" /> : null,
}));

const baseServer = {
	id: "srv1",
	name: "TakeFlow PROD",
	hostname: "prod-1",
	ip_address: "10.0.4.21",
	os: "linux",
	arch: "amd64",
	docker_version: "27.3.1",
	agent_version: "0.10.0",
	orchestrator: "docker",
	status: "online",
	cpu_model: "EPYC 7443P",
	cpu_cores: 20,
	mem_total: 125.7 * 1024 ** 3,
	current_cpu: 6.6,
	current_ram: 29.4,
	current_disk: 10,
	uptime_seconds: 510 * 86_400,
	cert_expires_at: new Date(Date.now() + 54 * 86_400_000).toISOString(),
	connectivity_status: "healthy",
	connectivity_details: {
		internet: { ok: true, ms: 18 },
		dns: { ok: true, ms: 4 },
		gateway: { ok: true, ms: 1 },
		http: { ok: 12, total: 12, latency_ms: 84 },
	},
	view_scope: "auto",
	tags: [],
} as unknown as ServerRecord;

const sampleMetric: MetricPoint = {
	timestamp: new Date().toISOString(),
	cpu_percent: 6.6,
	mem_percent: 29.4,
	mem_used: 36.9 * 1024 ** 3,
	mem_total: 125.7 * 1024 ** 3,
	load_1m: 1.21,
	load_5m: 1.38,
	load_15m: 1.52,
	disk_used: 180 * 1024 ** 3,
	disk_total: 1800 * 1024 ** 3,
	net_rx: 12.4 * 1024 ** 2,
	net_tx: 3.1 * 1024 ** 2,
	disk_io_read: 31 * 1024 ** 2,
	disk_io_write: 17 * 1024 ** 2,
	swap_used: 0,
	swap_total: 8 * 1024 ** 3,
	mem_available: 88 * 1024 ** 3,
	partitions: [
		{
			mountpoint: "/",
			device: "/dev/sda1",
			fstype: "ext4",
			total: 1800 * 1024 ** 3,
			used: 180 * 1024 ** 3,
			available: 1620 * 1024 ** 3,
			percent: 10,
		},
	],
	temperatures: [],
};

const sampleContainer = {
	id: "ctr1",
	server: "srv1",
	name: "postgres-main",
	image: "postgres:16",
	compose_service: "data",
	status: "running",
	current_cpu: 3.0,
	current_ram: 16.2 * 1024 ** 3,
	update_available: true,
} as unknown as ContainerRecord;

const sampleApp = {
	id: "app1",
	server: "srv1",
	source: "systemd",
	name: "docker.service",
	exec_path: "/usr/bin/dockerd",
	status: "running",
	cpu_percent: 0.9,
	mem_bytes: 1.1 * 1024 ** 3,
	ports: [],
} as unknown as HostAppRecord;

const failedBackup = {
	id: "rec1",
	policy: "pol1",
	server: "srv1",
	volume_name: "data_pgdata",
	status: "failed",
	error: "S3 upload timed out",
	started_at: new Date().toISOString(),
} as unknown as BackupRecordRecord;

const dailyPolicy = {
	id: "pol1",
	server: "srv1",
	target_type: "volume",
	volume: "prod-uploads",
	schedule: "30 18 * * *",
	retention_days: 30,
	enabled: true,
} as unknown as BackupPolicyRecord;

function renderOverview(overrides: Partial<React.ComponentProps<typeof ServerOverview>> = {}) {
	return render(
		<MemoryRouter>
			<TooltipProvider>
				<ServerOverview
					server={baseServer}
					metrics={[sampleMetric]}
					metricsPending={false}
					metricsError={false}
					range="24h"
					onRangeChange={vi.fn()}
					onRetryMetrics={vi.fn()}
					containers={[sampleContainer]}
					hostApps={[sampleApp]}
					workloadsPending={false}
					workloadsError={false}
					onRetryWorkloads={vi.fn()}
					alerts={[] as AlertRuleRecord[]}
					healthChecks={[] as HealthCheckRecord[]}
					backupPolicies={[dailyPolicy]}
					backupRecords={[failedBackup]}
					blackouts={[] as BlackoutWindowRecord[]}
					attentionPending={false}
					attentionError={false}
					attentionFailures={[]}
					onRetryAttention={vi.fn()}
					upNextPending={false}
					upNextError={false}
					upNextFailures={[]}
					onRetryUpNext={vi.fn()}
					backupPending={false}
					onRetryBackup={vi.fn()}
					onOpenContainers={vi.fn()}
					canViewContainers
					canManageContainers
					canManageApps
					canViewBackups
					canManageBackups
					canViewHealth
					canViewAlerts
					canManageServers
					{...overrides}
				/>
			</TooltipProvider>
		</MemoryRouter>,
	);
}

describe("ServerOverview", () => {
	it("renders charts, top workloads, attention, up next and server facts", async () => {
		const user = userEvent.setup();
		renderOverview();

		expect(screen.getByText("Resources")).toBeInTheDocument();
		expect(screen.getAllByText("CPU").length).toBeGreaterThan(0);
		expect(screen.getAllByText("Memory").length).toBeGreaterThan(0);
		expect(screen.getByText("Network")).toBeInTheDocument();
		expect(screen.getByText("Disk I/O")).toBeInTheDocument();

		expect(screen.getByText("Top workloads")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "postgres-main" })).toBeInTheDocument();
		expect(screen.getByText("docker.service")).toBeInTheDocument();

		expect(screen.getByText("Needs attention")).toBeInTheDocument();
		expect(screen.getByText("Backup failed · data_pgdata")).toBeInTheDocument();
		expect(screen.getByText("Image update for 1 container")).toBeInTheDocument();

		expect(screen.getByText("Up next")).toBeInTheDocument();
		expect(screen.getByText("prod-uploads backup")).toBeInTheDocument();

		expect(screen.getByText("connectivity ok")).toBeInTheDocument();
		expect(screen.getByText("net 18 · dns 4 · gw 1 ms")).toBeInTheDocument();
		expect(screen.getByText("12/12 OK · 84 ms")).toBeInTheDocument();
		expect(screen.getByText("host + docker")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Edit" }));
		expect(screen.getByTestId("edit-server-dialog")).toBeInTheDocument();
	});

	it("shows loading, empty, error QueryState and partial banner", () => {
		const { rerender } = renderOverview({
			metrics: [],
			metricsPending: true,
			workloadsPending: true,
			attentionPending: true,
			upNextPending: true,
		});

		expect(screen.getByText("Loading resource metrics")).toBeInTheDocument();
		expect(screen.getByRole("status", { name: "Loading workloads" })).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<ServerOverview
						server={baseServer}
						metrics={[]}
						metricsPending={false}
						metricsError
						range="24h"
						onRangeChange={vi.fn()}
						onRetryMetrics={vi.fn()}
						containers={[]}
						hostApps={[]}
						workloadsPending={false}
						workloadsError
						onRetryWorkloads={vi.fn()}
						alerts={[]}
						healthChecks={[]}
						backupPolicies={[]}
						backupRecords={[]}
						blackouts={[]}
						attentionPending={false}
						attentionError
						attentionFailures={[]}
						onRetryAttention={vi.fn()}
						upNextPending={false}
						upNextError
						upNextFailures={[]}
						onRetryUpNext={vi.fn()}
						backupPending={false}
						onRetryBackup={vi.fn()}
						onOpenContainers={vi.fn()}
						canViewContainers
						canManageContainers
						canManageApps
						canViewBackups
						canManageBackups
						canViewHealth
						canViewAlerts
						canManageServers
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);

		expect(screen.getByText("Couldn't load metrics")).toBeInTheDocument();
		expect(screen.getByText("Couldn't load workloads")).toBeInTheDocument();
		expect(screen.getByText("Couldn't load attention items")).toBeInTheDocument();
		expect(screen.getByText("Couldn't load the schedule")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<ServerOverview
						server={baseServer}
						metrics={[sampleMetric]}
						metricsPending={false}
						metricsError={false}
						range="24h"
						onRangeChange={vi.fn()}
						onRetryMetrics={vi.fn()}
						containers={[]}
						hostApps={[]}
						workloadsPending={false}
						workloadsError={false}
						workloadsPartialError="Containers couldn't load · showing host apps only"
						onRetryWorkloads={vi.fn()}
						alerts={[]}
						healthChecks={[]}
						backupPolicies={[]}
						backupRecords={[]}
						blackouts={[]}
						attentionPending={false}
						attentionError={false}
						attentionFailures={[{ source: "alerts", message: "Alert rules couldn't be checked" }]}
						onRetryAttention={vi.fn()}
						upNextPending={false}
						upNextError={false}
						upNextFailures={[]}
						onRetryUpNext={vi.fn()}
						backupPending={false}
						onRetryBackup={vi.fn()}
						onOpenContainers={vi.fn()}
						canViewContainers
						canManageContainers
						canManageApps
						canViewBackups
						canManageBackups
						canViewHealth
						canViewAlerts
						canManageServers
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);

		expect(
			screen.getByText("Some overview data couldn't refresh · showing available sections"),
		).toBeInTheDocument();
		expect(
			screen.getByText("Containers couldn't load · showing host apps only"),
		).toBeInTheDocument();
		expect(screen.getByText("Nothing scheduled")).toBeInTheDocument();
	});

	it("renders All clear when attention sources have no items", () => {
		renderOverview({
			containers: [{ ...sampleContainer, update_available: false }],
			backupRecords: [],
		});

		expect(screen.getByText("All clear")).toBeInTheDocument();
	});

	it("shows offline connectivity badge when server is offline", () => {
		renderOverview({
			server: { ...baseServer, status: "offline", connectivity_status: "healthy" },
		});

		expect(screen.queryByText("connectivity ok")).toBeNull();
		expect(screen.getByText("offline")).toBeInTheDocument();
	});

	it("updates metric card readout on bar hover and highlights the active bar", async () => {
		const user = userEvent.setup();
		const earlyMetric: MetricPoint = {
			...sampleMetric,
			timestamp: "2026-11-30T10:15:00",
			cpu_percent: 42.3,
		};
		const latestMetric: MetricPoint = {
			...sampleMetric,
			timestamp: "2026-11-30T14:45:00",
			cpu_percent: 6.6,
		};

		const { container } = renderOverview({ metrics: [earlyMetric, latestMetric] });

		expect(screen.getByText("6.6%")).toBeInTheDocument();
		const bars = container.querySelectorAll("[data-slot='metric-bar']");
		expect(bars.length).toBeGreaterThanOrEqual(2);
		const emptyBars = container.querySelectorAll("[data-slot='metric-bar-empty']");
		expect(emptyBars.length).toBe(4 * (48 - 2));

		await user.hover(bars[0] as HTMLElement);
		expect(screen.getByText("42.3%")).toBeInTheDocument();
		expect(bars[0]).toHaveAttribute("data-active", "true");
		expect(screen.getByText("10:15")).toBeInTheDocument();

		await user.unhover(bars[0] as HTMLElement);
		expect(screen.getByText("6.6%")).toBeInTheDocument();
		expect(bars[0]).not.toHaveAttribute("data-active");
	});

	it("lets a long image reference shrink without resizing the workload columns", () => {
		const image = `pgvector/pgvector:0.8.5-pg15-trixie@sha256:${"a1".repeat(32)}`;
		renderOverview({ containers: [{ ...sampleContainer, image }] });

		const sub = screen.getByTitle(`${image} · data`);
		expect(sub).toHaveClass("line-clamp-1", "break-all");
		expect(sub.closest("td")?.className).not.toMatch(/(?:^|\s)(?:w-|max-w-)/);
	});

	it("renders interactive row hover classes and subtle action icons on top workloads", () => {
		const { container } = renderOverview();

		const rows = container.querySelectorAll("tbody tr");
		expect(rows.length).toBe(2);
		expect(rows[0]).toHaveClass("group/row", "hover:bg-secondary");
		expect(rows[0]?.className).not.toMatch(/(?:^|\s)bg-secondary(?:\s|$)/);

		const logsLink = screen.getByRole("link", { name: "View logs for postgres-main" });
		const logsIcon = logsLink.querySelector("svg");
		expect(logsIcon).toHaveClass("text-subtle", "group-hover/row:text-foreground");

		const memoryHeader = screen.getByRole("columnheader", { name: "Memory" });
		expect(memoryHeader).toHaveClass("whitespace-nowrap");

		const retryButton = screen.getByRole("button", { name: "Retry" });
		expect(retryButton).toHaveClass("h-7", "px-3.5", "text-[14px]");
	});
});
