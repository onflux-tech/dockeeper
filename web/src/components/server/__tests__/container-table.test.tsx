import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ContainerTable } from "../container-table";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ContainerRecord } from "@/types/pocketbase";

const mocks = vi.hoisted(() => ({
	batchSubmit: vi.fn(),
	bulkApply: vi.fn(),
	bulkRemove: vi.fn(),
	cascadeDialogProps: null as Record<string, unknown> | null,
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
}));

vi.mock("@/hooks/use-tags", () => ({
	useTags: () => ({ data: { items: [] } }),
	useTagNames: () => ({
		data: { items: [{ name: "critical", color: "#ef4444", count: 1 }] },
	}),
	useBulkApplyTag: () => ({ mutate: mocks.bulkApply }),
	useBulkRemoveTag: () => ({ mutate: mocks.bulkRemove }),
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

vi.mock("@/hooks/use-batch", () => ({
	useBatchSubmit: () => ({ mutateAsync: mocks.batchSubmit }),
}));

vi.mock("@/components/batch-progress-dialog", () => ({ BatchProgressDialog: () => null }));
vi.mock("@/components/cascade-delete-dialog", () => ({
	CascadeDeleteDialog: (props: Record<string, unknown>) => {
		mocks.cascadeDialogProps = props;
		return null;
	},
}));

const containerFixture: ContainerRecord = {
	id: "ctr1",
	collectionId: "containers",
	collectionName: "containers",
	created: "",
	updated: "",
	server: "srv1",
	container_id: "docker1",
	name: "api",
	image: "ghcr.io/app/api:2.8.1",
	status: "running",
	desired_state: "running",
	ports: [],
	labels: [],
	env_vars: [],
	volumes: [],
	networks: [],
	resource_limits: {},
	restart_policy: "unless-stopped",
	command: "",
	entrypoint: "",
	container_created_at: "",
	started_at: "",
	compose_stack: "",
	compose_project: "",
	compose_service: "",
	update_digest: "",
	running_digest: "",
	update_available: false,
	last_update_check: "",
	current_cpu: 3,
	current_ram: 1024,
	current_ram_limit: 0,
};

function renderTable(
	serverStatus?: Record<string, string>,
	showServer = false,
	serverNames?: Record<string, string>,
) {
	return render(
		<MemoryRouter>
			<TooltipProvider>
				<ContainerTable
					containers={[containerFixture]}
					isLoading={false}
					showServer={showServer}
					sortKey="name"
					sortDir="asc"
					onSortChange={vi.fn()}
					serverStatus={serverStatus}
					serverNames={serverNames}
				/>
			</TooltipProvider>
		</MemoryRouter>,
	);
}

describe("ContainerTable image column", () => {
	it("lets the image shrink to the column and keeps the full reference on hover", () => {
		renderTable();

		const image = screen.getByTitle("ghcr.io/app/api:2.8.1");
		expect(image).toHaveClass("line-clamp-1", "break-all", "whitespace-normal", "min-w-36");
		expect(image).toHaveTextContent("ghcr.io/app/api:2.8.1");
		expect(image.closest("td")?.className).not.toMatch(/(?:^|\s)(?:w-|max-w-)/);
	});
});

describe("ContainerTable server status", () => {
	it("disables the row actions and explains why when the server is offline", async () => {
		const user = userEvent.setup();
		renderTable({ srv1: "offline" });

		const trigger = screen.getByRole("button", { name: "Actions" });
		expect(trigger).toBeDisabled();

		await user.hover(trigger.parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe("Server is offline");
	});

	it("keeps the row actions enabled when the server is online", () => {
		renderTable({ srv1: "online" });

		expect(screen.getByRole("button", { name: "Actions" })).toBeEnabled();
	});

	it("keeps the row actions enabled when the server status is unknown", () => {
		renderTable();

		expect(screen.getByRole("button", { name: "Actions" })).toBeEnabled();
	});

	it("keeps the row actions enabled when the server is degraded", () => {
		renderTable({ srv1: "degraded" });

		expect(screen.getByRole("button", { name: "Actions" })).toBeEnabled();
	});

	it("disables bulk actions with offline tooltip when selected container belongs to an offline host", async () => {
		const user = userEvent.setup();
		renderTable({ srv1: "offline" });

		const checkboxes = screen.getAllByRole("checkbox");
		await user.click(checkboxes[1]);

		for (const label of ["Start", "Stop", "Restart", "Remove"]) {
			const button = screen.getByRole("button", { name: label });
			expect(button).toBeDisabled();
			await user.hover(button.parentElement as HTMLElement);
			expect((await screen.findAllByRole("tooltip"))[0].textContent).toBe("Server is offline");
			await user.unhover(button.parentElement as HTMLElement);
		}
	});

	it("renders friendly server names when serverNames map is provided", () => {
		renderTable({ srv1: "online" }, true, { srv1: "fra-prod-01" });

		expect(screen.getByText("fra-prod-01")).toBeInTheDocument();
	});

	it("opens bulk Tag popover and passes entityIds on bulk Remove", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter>
				<TooltipProvider>
					<ContainerTable
						containers={[containerFixture, { ...containerFixture, id: "ctr2", name: "worker" }]}
						isLoading={false}
						sortKey="name"
						sortDir="asc"
						onSortChange={vi.fn()}
						serverStatus={{ srv1: "online" }}
						serverNames={{ srv1: "srv-a" }}
						groupByStack
					/>
				</TooltipProvider>
			</MemoryRouter>,
		);

		expect(screen.getByText("No stack")).toBeInTheDocument();

		const checkboxes = screen.getAllByRole("checkbox");
		await user.click(checkboxes[0]);

		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.click(screen.getByRole("button", { name: /critical/i }));
		expect(mocks.bulkApply).toHaveBeenCalledWith(
			expect.objectContaining({
				tag: "critical",
				resource_ids: ["ctr1", "ctr2"],
			}),
		);

		await user.click(screen.getByRole("button", { name: "Remove" }));
		expect(mocks.cascadeDialogProps?.entityIds).toEqual(["ctr1", "ctr2"]);
		expect(mocks.cascadeDialogProps?.items).toEqual([
			expect.objectContaining({ id: "ctr1", serverName: "srv-a" }),
			expect.objectContaining({ id: "ctr2", name: "worker", serverName: "srv-a" }),
		]);
	});

	it("passes the server name and status of a single container to the remove dialog", async () => {
		const user = userEvent.setup();
		renderTable({ srv1: "online" }, false, { srv1: "srv-a" });

		await user.click(screen.getByRole("button", { name: "Actions" }));
		await user.click(await screen.findByRole("menuitem", { name: /Remove/ }));

		expect(mocks.cascadeDialogProps?.entityIds).toEqual(["ctr1"]);
		expect(mocks.cascadeDialogProps?.serverName).toBe("srv-a");
		expect(mocks.cascadeDialogProps?.items).toEqual([
			expect.objectContaining({
				id: "ctr1",
				serverName: "srv-a",
				status: containerFixture.status,
			}),
		]);
	});
	it("names the container instead of counting when a single one is selected for removal", async () => {
		const user = userEvent.setup();
		renderTable({ srv1: "online" }, false, { srv1: "srv-a" });

		await user.click(screen.getAllByRole("checkbox")[1]);
		await user.click(screen.getByRole("button", { name: "Remove" }));

		expect(mocks.cascadeDialogProps?.entityIds).toEqual(["ctr1"]);
		expect(mocks.cascadeDialogProps?.entityName).toBe("api");
	});

	it("drops the selection of rows that are no longer on screen before removing", async () => {
		const user = userEvent.setup();
		const worker = { ...containerFixture, id: "ctr2", name: "worker" };
		const queue = { ...containerFixture, id: "ctr3", name: "queue" };
		const tree = (rows: ContainerRecord[]) => (
			<MemoryRouter>
				<TooltipProvider>
					<ContainerTable
						containers={rows}
						isLoading={false}
						sortKey="name"
						sortDir="asc"
						onSortChange={vi.fn()}
						serverStatus={{ srv1: "online" }}
						serverNames={{ srv1: "srv-a" }}
					/>
				</TooltipProvider>
			</MemoryRouter>
		);
		const { rerender } = render(tree([containerFixture, worker]));

		await user.click(screen.getAllByRole("checkbox")[0]);
		expect(screen.getByText("2 selected")).toBeInTheDocument();

		rerender(tree([queue]));
		expect(screen.queryByText(/selected/)).not.toBeInTheDocument();

		await user.click(screen.getAllByRole("checkbox")[1]);
		expect(screen.getByText("1 selected")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Remove" }));

		expect(mocks.cascadeDialogProps?.entityIds).toEqual(["ctr3"]);
		expect(mocks.cascadeDialogProps?.items).toEqual([expect.objectContaining({ id: "ctr3" })]);
	});
	it("sends only the visible rows when a bulk action runs after the page changed", async () => {
		const user = userEvent.setup();
		mocks.batchSubmit.mockResolvedValue({ job_id: "job1" });
		const worker = { ...containerFixture, id: "ctr2", name: "worker" };
		const tree = (rows: ContainerRecord[]) => (
			<MemoryRouter>
				<TooltipProvider>
					<ContainerTable
						containers={rows}
						isLoading={false}
						sortKey="name"
						sortDir="asc"
						onSortChange={vi.fn()}
						serverStatus={{ srv1: "online" }}
					/>
				</TooltipProvider>
			</MemoryRouter>
		);
		const { rerender } = render(tree([containerFixture, worker]));

		await user.click(screen.getAllByRole("checkbox")[0]);
		rerender(tree([worker]));
		await user.click(screen.getByRole("button", { name: "Start" }));

		expect(mocks.batchSubmit).toHaveBeenCalledWith({
			action: "start",
			container_ids: ["ctr2"],
		});
	});
	it("applies a bulk tag only to the visible rows after the page changed", async () => {
		const user = userEvent.setup();
		const worker = { ...containerFixture, id: "ctr2", name: "worker" };
		const tree = (rows: ContainerRecord[]) => (
			<MemoryRouter>
				<TooltipProvider>
					<ContainerTable
						containers={rows}
						isLoading={false}
						sortKey="name"
						sortDir="asc"
						onSortChange={vi.fn()}
						serverStatus={{ srv1: "online" }}
					/>
				</TooltipProvider>
			</MemoryRouter>
		);
		const { rerender } = render(tree([containerFixture, worker]));

		await user.click(screen.getAllByRole("checkbox")[0]);
		rerender(tree([worker]));
		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.click(screen.getByRole("button", { name: /critical/i }));

		expect(mocks.bulkApply).toHaveBeenLastCalledWith(
			expect.objectContaining({ tag: "critical", resource_ids: ["ctr2"] }),
		);
	});
});
