import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ImageListItem } from "@/hooks/use-images";
import { formatClock, nextCronOccurrence } from "@/lib/overview";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	ContainerRecord,
	ProxyRouteRecord,
	ServerRecord,
	VolumeRecord,
} from "@/types/pocketbase";
import {
	BackupsTabState,
	NetworkProxyTabState,
	ProcessesTabState,
	ServerOfflineBanner,
	StorageTabState,
} from "../server-tab-states";

const offlineServer = {
	id: "srv1",
	name: "TakeFlow PROD",
	agent_version: "0.9.0",
	status: "offline",
	last_seen: "2026-11-30T14:02:00",
	connectivity_checked_at: "2026-11-30T14:01:00",
	connectivity_details: null,
} as unknown as ServerRecord;

function wrap(ui: React.ReactNode) {
	return render(
		<MemoryRouter>
			<TooltipProvider>{ui}</TooltipProvider>
		</MemoryRouter>,
	);
}

describe("Server tab states", () => {
	it("renders the page-level offline banner", () => {
		wrap(<ServerOfflineBanner server={offlineServer} />);

		expect(screen.getByText("The agent disconnected at 14:02")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Troubleshoot/ })).toHaveAttribute(
			"href",
			"/events?server=srv1",
		);
	});

	it("renders all four states of Processes", () => {
		const { rerender } = wrap(<ProcessesTabState variant="loading" />);
		expect(screen.getByText("Waiting for the first report · every 15 s")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<ProcessesTabState variant="empty" server={offlineServer} onUpdateAgent={vi.fn()} />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Processes need agent 0.10.0")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Update agent/ })).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<ProcessesTabState variant="error" failureCount={3} onRetry={vi.fn()} />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Couldn't load processes")).toBeInTheDocument();
		expect(screen.getByText("Tried 3 times · realtime resumes on its own")).toBeInTheDocument();
		expect(
			screen.getByText("The manager didn't answer. The rest of the page keeps working."),
		).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<ProcessesTabState variant="error" failureCount={1} status={500} onRetry={vi.fn()} />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(
			screen.getByText("The manager didn't answer (500). The rest of the page keeps working."),
		).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<ProcessesTabState variant="offline" server={offlineServer}>
						<div>stale-rows</div>
					</ProcessesTabState>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Last report 14:02 · may have changed since")).toBeInTheDocument();
		expect(
			screen.getByText("Restart on owning apps pauses until it reconnects"),
		).toBeInTheDocument();
	});

	it("renders all four states of Network & proxy", () => {
		const route = {
			id: "r1",
			name: "checkout",
			hosts: ["checkout.takeflow.app"],
		} as unknown as ProxyRouteRecord;
		const { rerender } = wrap(<NetworkProxyTabState variant="loading" />);
		expect(screen.getByText("Probing internet, DNS and gateway")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<NetworkProxyTabState variant="empty" />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("No proxy detected")).toBeInTheDocument();
		expect(screen.getByText("traefik")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<NetworkProxyTabState variant="error" permissionDenied />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("You can't see proxy routes")).toBeInTheDocument();
		expect(screen.getByText("proxies.view")).toBeInTheDocument();
		const lockState = screen
			.getByText("You can't see proxy routes")
			.closest("[data-slot='query-state']");
		expect(lockState?.querySelector("span.bg-secondary")).toHaveClass("border-0", "bg-secondary");

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<NetworkProxyTabState
						variant="offline"
						server={offlineServer}
						routes={[route]}
						totalRoutes={23}
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("No probe since 14:01")).toBeInTheDocument();
		expect(screen.getByText("checkout.takeflow.app")).toBeInTheDocument();
		expect(screen.getByText("Routes as of 14:01 · 23 total")).toBeInTheDocument();
	});

	it("shows the last known status of each offline route and tolerates a missing host list", () => {
		const routes = [
			{ id: "r1", name: "alpha", hosts: ["alpha.example.test"], status: "healthy" },
			{ id: "r2", name: "beta", hosts: ["beta.example.test"], status: "degraded" },
			{ id: "r3", name: "gamma-redirect", hosts: null, status: "unknown" },
			{ id: "r4", name: "delta", hosts: ["delta.example.test"], status: "paused" },
		] as unknown as ProxyRouteRecord[];

		wrap(
			<NetworkProxyTabState
				variant="offline"
				server={offlineServer}
				routes={routes}
				totalRoutes={3}
			/>,
		);

		const row = (label: string) => screen.getByText(label).parentElement as HTMLElement;
		expect(within(row("alpha.example.test")).getByText("Active")).toBeInTheDocument();
		expect(within(row("beta.example.test")).getByText("Degraded")).toBeInTheDocument();
		expect(within(row("gamma-redirect")).getByText("Unknown")).toBeInTheDocument();
		expect(within(row("delta.example.test")).getByText("Unknown")).toBeInTheDocument();
	});

	it("renders the loading, empty and error states of Storage", () => {
		const image = {
			id: "img1",
			server: "srv1",
			image_id: "sha256:123",
			tags: ["n8nio/n8n:1.72.1"],
			size: 1_100_000_000,
			in_use: false,
			created_at: "",
		} as ImageListItem;
		const danglingImage = {
			id: "img2",
			server: "srv1",
			image_id: "sha256:9f2c1d0a1234",
			tags: [],
			size: 640_000_000,
			in_use: false,
			created_at: "",
		} as ImageListItem;
		const { rerender } = wrap(<StorageTabState variant="loading" />);
		expect(screen.getByText("Loading volumes and images")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<StorageTabState variant="empty" canManageVolumes onNewVolume={vi.fn()} />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("No volumes yet")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /New volume/ })).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<StorageTabState
						variant="error"
						images={[image, danglingImage]}
						errorMessage="Error response from daemon"
						onRetry={vi.fn()}
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Prune failed")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
		expect(screen.getByText("unused")).toBeInTheDocument();
		expect(screen.getByText("<none> 9f2c1d0a")).toBeInTheDocument();
		expect(screen.getByText("dangling")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<StorageTabState
						variant="error"
						errorTitle="Couldn't load storage"
						errorMessage="timeout"
						onRetry={vi.fn()}
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Couldn't load storage")).toBeInTheDocument();
		expect(screen.queryByText("0")).not.toBeInTheDocument();
	});

	it("renders all four states of Backups", () => {
		const volume = { id: "v1", name: "data_pgdata", in_use: true } as VolumeRecord;
		const container = {
			id: "c1",
			server: "srv1",
			name: "postgres-main",
			volumes: [{ Name: "data_pgdata", Source: "data_pgdata" }],
		} as unknown as ContainerRecord;
		const policy = {
			id: "p1",
			volume: "prod-uploads",
			schedule: "30 18 * * *",
			enabled: true,
		} as BackupPolicyRecord;
		const record = {
			id: "b1",
			volume_name: "data_pgdata",
			status: "failed",
			started_at: new Date().toISOString(),
		} as BackupRecordRecord;

		const { rerender } = wrap(<BackupsTabState variant="loading" />);
		expect(screen.getByText("Loading policies and runs")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<BackupsTabState
						variant="empty"
						volumes={[volume]}
						containers={[container]}
						canManageBackups
						onNewPolicy={vi.fn()}
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("No backup policies")).toBeInTheDocument();
		expect(screen.getByText("0 of 1 volumes in use are protected.")).toBeInTheDocument();
		expect(screen.getByText("data_pgdata")).toBeInTheDocument();
		expect(screen.getByText("· used by postgres-main")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<BackupsTabState variant="error" s3Missing={["s3_endpoint", "s3_access_key"]} />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("S3 isn't configured")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Open settings/ })).toHaveAttribute(
			"href",
			"/settings?tab=system",
		);

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<BackupsTabState
						variant="offline"
						server={offlineServer}
						policies={[policy]}
						records={[record]}
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Agent offline since 14:02")).toBeInTheDocument();
		const expectedClock = formatClock(nextCronOccurrence("30 18 * * *", new Date())!);
		expect(screen.getByText(`${expectedClock} · prod-uploads`)).toBeInTheDocument();
		expect(screen.getByText("Back up now and restore pause while offline")).toBeInTheDocument();
	});
});
