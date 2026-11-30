import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useHasCapability } from "@/hooks/use-permissions";
import { useContainerSummary } from "@/hooks/use-containers";
import { useHostAppSummary } from "@/hooks/use-host-inventory";
import { useImagesList } from "@/hooks/use-images";
import { useHealthChecks } from "@/hooks/use-health-checks";
import { useBackupPolicies } from "@/hooks/use-backups";
import { useTagNames } from "@/hooks/use-tags";
import { useSystemVersion } from "@/hooks/use-settings";
import { useServers, useDeleteServer } from "@/hooks/use-servers";
import type { ServerRecord } from "@/types/pocketbase";
import ServersPage from "../servers";

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: vi.fn(() => true),
}));
vi.mock("@/hooks/use-servers", () => ({
	useServers: vi.fn(),
	useDeleteServer: vi.fn(() => ({ mutate: vi.fn() })),
}));
vi.mock("@/hooks/use-containers", () => ({ useContainerSummary: vi.fn() }));
vi.mock("@/hooks/use-host-inventory", () => ({ useHostAppSummary: vi.fn() }));
vi.mock("@/hooks/use-images", () => ({ useImagesList: vi.fn() }));
vi.mock("@/hooks/use-health-checks", () => ({ useHealthChecks: vi.fn() }));
vi.mock("@/hooks/use-backups", () => ({ useBackupPolicies: vi.fn() }));
vi.mock("@/hooks/use-tags", () => ({ useTagNames: vi.fn() }));
vi.mock("@/hooks/use-settings", () => ({ useSystemVersion: vi.fn() }));

function makeServer(overrides: Partial<ServerRecord> = {}): ServerRecord {
	return {
		id: "s1",
		name: "TakeFlow PROD",
		hostname: "tf-prod-01",
		ip_address: "10.0.1.12",
		os: "linux",
		arch: "amd64",
		docker_version: "27.3.1",
		agent_version: "0.10.0",
		status: "online",
		orchestrator: "docker",
		last_seen: "2026-11-30T14:02:00Z",
		enrolled_at: "2026-11-01T12:00:00Z",
		labels: null,
		cert_expires_at: "",
		description: "",
		cpu_model: "",
		cpu_cores: 4,
		mem_total: 0,
		current_cpu: 6.6,
		current_ram: 29.4,
		current_disk: 10,
		uptime_seconds: 510 * 86_400,
		connectivity_status: "healthy",
		connectivity_checked_at: "",
		connectivity_latency_ms: 0,
		connectivity_details: null,
		view_scope: "auto",
		tags: ["prod", "eu-west"],
		...overrides,
	} as ServerRecord;
}

function serversQuery(overrides: Record<string, unknown> = {}) {
	return {
		data: [makeServer()],
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
		failureCount: 0,
		dataUpdatedAt: Date.now(),
		...overrides,
	};
}

function renderPage(initialEntry = "/servers") {
	return render(
		<MemoryRouter initialEntries={[initialEntry]}>
			<ServersPage />
		</MemoryRouter>,
	);
}

describe("ServersPage", () => {
	beforeEach(() => {
		vi.mocked(useHasCapability).mockReturnValue(true);
		vi.mocked(useServers).mockReturnValue(serversQuery() as never);
		vi.mocked(useContainerSummary).mockReturnValue({
			data: {
				total: 428,
				running: 400,
				stopped: 28,
				by_server: { s1: 128 },
				server_by_container: {},
			},
		} as never);
		vi.mocked(useHostAppSummary).mockReturnValue({
			data: { total: 90, by_server: { s1: 4 } },
		} as never);
		vi.mocked(useImagesList).mockReturnValue({
			data: Array.from({ length: 214 }, (_, index) => ({ id: `img-${index}` })),
		} as never);
		vi.mocked(useHealthChecks).mockReturnValue({
			data: Array.from({ length: 12 }, (_, index) => ({ id: `check-${index}` })),
		} as never);
		vi.mocked(useBackupPolicies).mockReturnValue({
			data: Array.from({ length: 6 }, (_, index) => ({ id: `policy-${index}` })),
		} as never);
		vi.mocked(useTagNames).mockReturnValue({
			data: {
				items: [
					{ name: "prod", color: "#3ddc84", count: 3 },
					{ name: "dev", color: "#f5b83d", count: 1 },
				],
			},
		} as never);
		vi.mocked(useSystemVersion).mockReturnValue({ data: { version: "0.10.0" } } as never);
		vi.mocked(useDeleteServer).mockReturnValue({ mutate: vi.fn() } as never);
	});

	it("renders the fleet, counts, row details and agent note", () => {
		renderPage();

		expect(screen.getByRole("heading", { name: "Servers" })).toBeInTheDocument();
		expect(screen.getByText("1 server · all online")).toBeInTheDocument();
		expect(screen.getByText("428")).toBeInTheDocument();
		expect(screen.getByText("90")).toBeInTheDocument();
		expect(screen.getByText("214")).toBeInTheDocument();
		expect(screen.getByText("12")).toBeInTheDocument();
		expect(screen.getByText("6")).toBeInTheDocument();

		expect(screen.getByText("TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("tf-prod-01 · 10.0.1.12")).toBeInTheDocument();
		expect(screen.getByText("eu-west")).toBeInTheDocument();
		expect(screen.getByText("128 containers")).toBeInTheDocument();
		expect(screen.getByText("6.6%")).toBeInTheDocument();
		expect(screen.getByText("510d")).toBeInTheDocument();
		expect(screen.getByText("The agent matches the manager version (0.10.0).")).toBeInTheDocument();
		expect(screen.getAllByRole("button", { name: /Add server/i }).length).toBeGreaterThan(0);
	});

	it("shows the loading state", () => {
		vi.mocked(useServers).mockReturnValue(
			serversQuery({ data: undefined, isLoading: true }) as never,
		);
		renderPage();

		expect(screen.getByText("Loading servers")).toBeInTheDocument();
		expect(screen.getByText("Loading your fleet")).toBeInTheDocument();
		expect(screen.queryByText("No servers yet")).not.toBeInTheDocument();
	});

	it("shows the empty state and gates the CTA", () => {
		vi.mocked(useServers).mockReturnValue(serversQuery({ data: [] }) as never);
		const { unmount } = renderPage();

		expect(screen.getByText("No servers yet")).toBeInTheDocument();
		expect(screen.getByText("Add server shows the install command.")).toBeInTheDocument();
		expect(screen.getAllByRole("button", { name: /Add server/i })).toHaveLength(2);
		unmount();

		vi.mocked(useHasCapability).mockImplementation((capability) => capability === "servers.view");
		renderPage();

		expect(screen.getByText("No servers yet")).toBeInTheDocument();
		expect(screen.queryByText("Add server shows the install command.")).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Add server/i })).not.toBeInTheDocument();
	});

	it("shows the error state and retries", async () => {
		const refetch = vi.fn();
		vi.mocked(useServers).mockReturnValue(
			serversQuery({ data: undefined, isError: true, failureCount: 2, refetch }) as never,
		);
		const user = userEvent.setup();
		renderPage();

		expect(screen.getByText("Couldn't load servers")).toBeInTheDocument();
		expect(screen.getByText("The fleet list is unavailable")).toBeInTheDocument();
		expect(
			screen.getByText("Tried 2 times · live updates resume on their own"),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /Retry/i }));
		expect(refetch).toHaveBeenCalled();
	});

	it("shows the partial refresh banner with data", async () => {
		const refetch = vi.fn();
		vi.mocked(useServers).mockReturnValue(
			serversQuery({
				isError: true,
				failureCount: 1,
				refetch,
				dataUpdatedAt: new Date(2026, 10, 30, 14, 1).getTime(),
			}) as never,
		);
		const user = userEvent.setup();
		renderPage();

		expect(screen.getByText(/Couldn't refresh · showing the list from/)).toBeInTheDocument();
		expect(screen.getByText("TakeFlow PROD")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(refetch).toHaveBeenCalled();
	});

	it("shows the offline banner", () => {
		vi.mocked(useServers).mockReturnValue(
			serversQuery({ data: [makeServer({ status: "offline" })] }) as never,
		);
		renderPage();

		expect(screen.getByText(/offline since/)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Troubleshoot/i })).toBeInTheDocument();
	});

	it("shows no match and clears the filters", async () => {
		const user = userEvent.setup();
		renderPage("/servers?search=zzz");

		expect(screen.getByText("No servers match your filters")).toBeInTheDocument();
		expect(screen.getByText("zzz")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /Clear filters/i }));
		expect(await screen.findByText("TakeFlow PROD")).toBeInTheDocument();
	});

	it("shows zero containers for a server without any", () => {
		vi.mocked(useServers).mockReturnValue(
			serversQuery({ data: [makeServer({ id: "s2", name: "empty" })] }) as never,
		);
		vi.mocked(useContainerSummary).mockReturnValue({
			data: { total: 0, running: 0, stopped: 0, by_server: {}, server_by_container: {} },
		} as never);
		renderPage();

		expect(screen.getByText("0 containers")).toBeInTheDocument();
	});

	it("renders a zero metric for an online server", () => {
		vi.mocked(useServers).mockReturnValue(
			serversQuery({ data: [makeServer({ current_cpu: 0 })] }) as never,
		);
		renderPage();

		expect(screen.getByText("0.0%")).toBeInTheDocument();
	});

	it("filters by tag", () => {
		vi.mocked(useServers).mockReturnValue(
			serversQuery({
				data: [
					makeServer(),
					makeServer({ id: "s2", name: "TakeFlow DEV", hostname: "tf-dev-01", tags: ["dev"] }),
				],
			}) as never,
		);
		renderPage("/servers?tag=prod");

		expect(screen.getByText("TakeFlow PROD")).toBeInTheDocument();
		expect(screen.queryByText("TakeFlow DEV")).not.toBeInTheDocument();
	});

	it("degrades without the tab capabilities", async () => {
		vi.mocked(useHasCapability).mockImplementation((capability) => capability === "servers.view");
		const user = userEvent.setup();
		renderPage();

		expect(useContainerSummary).toHaveBeenCalledWith(false);
		expect(useHostAppSummary).toHaveBeenCalledWith(false);
		expect(useImagesList).toHaveBeenCalledWith(false);
		expect(useHealthChecks).toHaveBeenCalledWith(undefined, 30_000, false);
		expect(useBackupPolicies).toHaveBeenCalledWith(undefined, false);
		expect(useTagNames).toHaveBeenCalledWith("server", false);
		expect(screen.queryByRole("button", { name: /Add server/i })).not.toBeInTheDocument();
		expect(screen.getAllByRole("link")).toHaveLength(1);

		await user.click(screen.getByRole("button", { name: "Actions for TakeFlow PROD" }));
		expect(screen.getByText("View details")).toBeInTheDocument();
		expect(screen.queryByText("Edit")).not.toBeInTheDocument();
		expect(screen.queryByText("Delete server")).not.toBeInTheDocument();
	});
});
