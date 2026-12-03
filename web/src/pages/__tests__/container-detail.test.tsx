import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";

const mockUseRecord = vi.fn();

vi.mock("@/hooks/use-record", () => ({
	useRecord: (...args: unknown[]) => mockUseRecord(...args),
}));

vi.mock("@/hooks/use-realtime", () => ({ useRealtime: vi.fn() }));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: [{ id: "s1", name: "TakeFlow PROD" }] }),
}));

vi.mock("@/hooks/use-container-metrics", () => ({
	useContainerMetrics: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/use-container-actions", () => ({
	useContainerActions: () => ({
		start: { mutate: vi.fn() },
		stop: { mutate: vi.fn() },
		restart: { mutate: vi.fn() },
		pause: { mutate: vi.fn() },
		unpause: { mutate: vi.fn() },
		update: { mutate: vi.fn() },
	}),
	useRemoveContainerWithCascade: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/hooks/use-desired-state", () => ({
	useDesiredState: () => ({ mutate: vi.fn() }),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
}));

vi.mock("@/components/tag-selector", () => ({ TagSelector: () => null }));
vi.mock("@/components/container/container-info", () => ({ ContainerInfo: () => null }));
vi.mock("@/components/container/container-metrics", () => ({ ContainerMetrics: () => null }));
vi.mock("@/components/container/log-viewer", () => ({ LogViewer: () => null }));
vi.mock("@/components/container/resource-editor", () => ({ ResourceEditor: () => null }));
vi.mock("@/components/container/env-editor", () => ({ EnvEditor: () => null }));
vi.mock("@/components/server/image-updates-dialogs", () => ({
	UpdateHistoryDialog: () => null,
}));

vi.mock("@/components/cascade-delete-dialog", () => ({
	CascadeDeleteDialog: ({ open, serverName }: { open: boolean; serverName?: string }) =>
		open ? <div data-testid="remove-dialog" data-server-name={serverName ?? ""} /> : null,
}));

import ContainerDetailPage from "../container-detail";

const container = {
	id: "c1",
	server: "s1",
	name: "aurora-erp",
	image: "aurora:1",
	status: "exited",
	update_available: false,
};

function renderPage() {
	return render(
		<MemoryRouter initialEntries={["/containers/c1"]}>
			<Routes>
				<Route path="/containers/:id" element={<ContainerDetailPage />} />
			</Routes>
		</MemoryRouter>,
	);
}

describe("ContainerDetailPage", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseRecord.mockImplementation((collection: string, id?: string) => {
			if (collection === "containers" && id === "c1") {
				return { data: container, isLoading: false, isError: false, refetch: vi.fn() };
			}
			if (collection === "servers") {
				throw new Error("servers must come from the route");
			}
			return { data: undefined, isLoading: false, isError: false, refetch: vi.fn() };
		});
	});

	it("opens the remove dialog with the name of the container's server", async () => {
		const user = userEvent.setup();
		renderPage();

		await user.click(screen.getByRole("button", { name: "Actions" }));
		await user.click(await screen.findByRole("menuitem", { name: /Remove/ }));

		expect(screen.getByTestId("remove-dialog")).toHaveAttribute(
			"data-server-name",
			"TakeFlow PROD",
		);
	});
});
