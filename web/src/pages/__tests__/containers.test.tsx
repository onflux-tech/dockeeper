import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ContainerRecord, ServerRecord } from "@/types/pocketbase";
import ContainersPage from "../containers";

const mocks = vi.hoisted(() => ({
	canManageContainers: true,
	canViewHealth: true,
	isError: false,
	servers: [
		{ id: "srv1", name: "fra-prod-01", status: "online" },
		{ id: "srv2", name: "hkg-edge-02", status: "offline" },
	] as ServerRecord[],
	containers: [
		{
			id: "c1",
			server: "srv1",
			name: "api-1",
			image: "ghcr.io/app/api:1.0",
			status: "running",
		},
		{
			id: "c2",
			server: "srv2",
			name: "edge-proxy",
			image: "caddy:2",
			status: "running",
		},
	] as ContainerRecord[],
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => {
		if (cap === "containers.manage") return mocks.canManageContainers;
		if (cap === "health.view") return mocks.canViewHealth;
		return true;
	},
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: mocks.servers }),
}));

vi.mock("@/hooks/use-containers", () => ({
	useContainerSummary: () => ({ data: { total: 2, by_server: { srv1: 1, srv2: 1 } } }),
}));

vi.mock("@/hooks/use-host-inventory", () => ({
	useHostAppSummary: () => ({ data: { total: 4 } }),
}));

vi.mock("@/hooks/use-images", () => ({
	useImagesList: () => ({ data: [{ id: "img1" }] }),
}));

vi.mock("@/hooks/use-health-checks", () => ({
	useHealthChecks: () => ({ data: [] }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupPolicies: () => ({ data: [{ id: "bp1" }] }),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({
		data: mocks.isError ? undefined : { items: mocks.containers, totalItems: 2, totalPages: 1 },
		isLoading: false,
		isError: mocks.isError,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-realtime", () => ({ useRealtime: vi.fn() }));
vi.mock("@/hooks/use-tags", () => ({
	useTags: () => ({ data: { items: [] } }),
	useTagNames: () => ({ data: { items: [] } }),
	useBulkApplyTag: () => ({ mutate: vi.fn() }),
	useBulkRemoveTag: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/use-container-actions", () => ({
	useContainerActions: () => ({
		start: { mutate: vi.fn() },
		stop: { mutate: vi.fn() },
		pause: { mutate: vi.fn() },
		unpause: { mutate: vi.fn() },
		restart: { mutate: vi.fn() },
		update: { mutate: vi.fn() },
	}),
	useRemoveContainerWithCascade: () => ({ mutate: vi.fn() }),
	executeBulkRemoveWithCascade: vi.fn(),
}));
vi.mock("@/hooks/use-batch", () => ({ useBatchSubmit: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/components/server-filter-select", () => ({ ServerFilterSelect: () => null }));
vi.mock("@/components/tag-filter-select", () => ({ TagFilterSelect: () => null }));
vi.mock("@/components/batch-progress-dialog", () => ({ BatchProgressDialog: () => null }));
vi.mock("@/components/cascade-delete-dialog", () => ({ CascadeDeleteDialog: () => null }));
vi.mock("@/components/servers/fleet-tabs", () => ({
	FleetTabs: ({ counts }: { counts?: Record<string, number | undefined> }) => (
		<div data-testid="fleet-tabs" data-counts={JSON.stringify(counts)} />
	),
}));
vi.mock("@/components/container/container-sheet", () => ({ ContainerSheet: () => null }));

describe("ContainersPage", () => {
	beforeEach(() => {
		mocks.canManageContainers = true;
		mocks.canViewHealth = true;
		mocks.isError = false;
	});

	it("shows friendly server names and disables row actions on offline servers", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter>
				<TooltipProvider>
					<ContainersPage />
				</TooltipProvider>
			</MemoryRouter>,
		);

		expect(screen.getByRole("heading", { name: "Servers" })).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Add server/i })).toBeInTheDocument();
		expect(screen.getByText("fra-prod-01")).toBeInTheDocument();
		expect(screen.getByText("hkg-edge-02")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /New container/i })).toBeInTheDocument();
		expect(screen.getByTestId("fleet-tabs")).toHaveAttribute(
			"data-counts",
			JSON.stringify({
				servers: 2,
				containers: 2,
				apps: 4,
				images: 1,
				healthChecks: 0,
				backups: 1,
			}),
		);

		const triggers = screen.getAllByRole("button", { name: "Actions" });
		expect(triggers[0]).toBeEnabled();
		expect(triggers[1]).toBeDisabled();

		await user.hover(triggers[1].parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe("Server is offline");

		const searchInput = screen.getByPlaceholderText("Search name, image or server");
		expect(searchInput.parentElement).toHaveClass("flex-1", "sm:w-64");
		expect(searchInput.parentElement?.parentElement).toHaveClass("flex-wrap");
	});

	it("hides New container without containers.manage and shows QueryState on error", () => {
		mocks.canManageContainers = false;
		mocks.isError = true;
		render(
			<MemoryRouter>
				<TooltipProvider>
					<ContainersPage />
				</TooltipProvider>
			</MemoryRouter>,
		);

		expect(screen.queryByRole("link", { name: /New container/i })).not.toBeInTheDocument();
		expect(screen.getByText("Couldn't load containers")).toBeInTheDocument();
	});
});
