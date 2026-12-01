import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ContainerRecord, ServerRecord } from "@/types/pocketbase";
import ContainersPage from "../containers";

const mocks = vi.hoisted(() => ({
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
	useHasCapability: () => true,
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: mocks.servers }),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({
		data: { items: mocks.containers, totalItems: 2, totalPages: 1 },
		isLoading: false,
	}),
}));

vi.mock("@/hooks/use-realtime", () => ({ useRealtime: vi.fn() }));
vi.mock("@/hooks/use-tags", () => ({
	useTags: () => ({ data: { items: [] } }),
	useTagNames: () => ({ data: { items: [] } }),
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

describe("ContainersPage", () => {
	it("shows friendly server names and disables row actions on offline servers", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter>
				<TooltipProvider>
					<ContainersPage />
				</TooltipProvider>
			</MemoryRouter>,
		);

		expect(screen.getByText("fra-prod-01")).toBeInTheDocument();
		expect(screen.getByText("hkg-edge-02")).toBeInTheDocument();

		const triggers = screen.getAllByRole("button", { name: "Actions" });
		expect(triggers[0]).toBeEnabled();
		expect(triggers[1]).toBeDisabled();

		await user.hover(triggers[1].parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe("Server is offline");

		const searchInput = screen.getByPlaceholderText("Search containers...");
		expect(searchInput.parentElement).toHaveClass("flex-1", "sm:w-64");
		expect(searchInput.parentElement?.parentElement).toHaveClass("flex-wrap");
	});
});
