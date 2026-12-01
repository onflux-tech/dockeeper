import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ImageListItem } from "@/hooks/use-images";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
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

	it("renders all four states of Storage", () => {
		const image = {
			id: "img1",
			server: "srv1",
			image_id: "sha256:123",
			tags: ["n8nio/n8n:1.72.1"],
			size: 1_100_000_000,
			in_use: true,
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
						images={[image]}
						errorMessage="Error response from daemon"
						onRetry={vi.fn()}
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Prune failed")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();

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

		rerender(
			<MemoryRouter>
				<TooltipProvider>
					<StorageTabState variant="offline" server={offlineServer} images={[image]} />
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("Sizes and usage as of 14:02")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Prune dangling/ })).toBeDisabled();
	});

	it("renders all four states of Backups", () => {
		const volume = { id: "v1", name: "data_pgdata", in_use: true } as VolumeRecord;
		const policy = { id: "p1", volume: "prod-uploads", enabled: true } as BackupPolicyRecord;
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
						canManageBackups
						onNewPolicy={vi.fn()}
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);
		expect(screen.getByText("No backup policies")).toBeInTheDocument();
		expect(screen.getByText("0 of 1 volumes in use are protected.")).toBeInTheDocument();
		expect(screen.getByText("data_pgdata")).toBeInTheDocument();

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
		expect(screen.getByText("Back up now and restore pause while offline")).toBeInTheDocument();
	});
});
