import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { StackSheet } from "../stack-sheet";
import type { ComposeStackSummary } from "@/hooks/use-compose";
import type { ContainerRecord } from "@/types/pocketbase";

const mockUseComposeStack = vi.fn();
const mockUseCollection = vi.fn();
const mockStreamComposeOp = vi.fn();
const mockValidateMutateAsync = vi.fn();
const mockUpdateMutateAsync = vi.fn();
const mockDeleteMutate = vi.fn();
const mockCanManage = vi.fn();
const mockCanViewContainers = vi.fn();

const toastMock = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
}));

vi.mock("sonner", () => ({
	toast: toastMock,
}));

vi.mock("@/hooks/use-compose", () => ({
	useComposeStack: (...args: unknown[]) => mockUseComposeStack(...args),
	useUpdateStack: () => ({ mutateAsync: mockUpdateMutateAsync, isPending: false }),
	useDeleteStack: () => ({ mutate: mockDeleteMutate, isPending: false }),
	useValidateCompose: () => ({ mutateAsync: mockValidateMutateAsync, isPending: false }),
	streamComposeOp: (...args: unknown[]) => mockStreamComposeOp(...args),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (...args: unknown[]) => mockUseCollection(...args),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) =>
		cap === "containers.view" ? mockCanViewContainers() : mockCanManage(),
}));

vi.mock("@/components/container/log-viewer", () => ({
	LogViewer: ({ containerId, containerName }: { containerId: string; containerName?: string }) => (
		<div data-testid="single-log-viewer">
			LogViewer:{containerId}:{containerName}
		</div>
	),
}));

vi.mock("@/components/multi-log-viewer", () => ({
	MultiLogViewer: ({
		containerIds,
		searchPlaceholder,
	}: {
		containerIds: string[];
		searchPlaceholder?: string;
	}) => (
		<div data-testid="multi-log-viewer">
			MultiLogViewer:{containerIds.join(",")}:{searchPlaceholder}
		</div>
	),
}));

const stacks: ComposeStackSummary[] = [
	{
		id: "st1",
		server: "s1",
		name: "api",
		status: "running",
		source: "managed",
		services_count: 3,
		deployed_at: "2026-12-01T10:00:00Z",
		created: "2026-11-28T10:00:00Z",
	},
	{
		id: "st2",
		server: "s1",
		name: "billing",
		status: "stopped",
		source: "imported",
		services_count: 2,
		deployed_at: "",
		created: "2026-11-29T10:00:00Z",
	},
];

const twoContainers: ContainerRecord[] = [
	{
		id: "c1",
		server: "s1",
		name: "api-web-1",
		image: "api:2.8.1",
		status: "running",
		compose_stack: "st1",
		compose_service: "web",
		current_cpu: 0.4,
		current_ram: 1024 * 1024 * 256,
	} as unknown as ContainerRecord,
	{
		id: "c2",
		server: "s1",
		name: "api-worker",
		image: "api:2.8.1",
		status: "running",
		compose_stack: "st1",
		compose_service: "worker",
		current_cpu: 0.2,
		current_ram: 1024 * 1024 * 128,
	} as unknown as ContainerRecord,
];

function renderSheet(props?: Partial<React.ComponentProps<typeof StackSheet>>) {
	return render(
		<MemoryRouter>
			<StackSheet
				open
				onOpenChange={vi.fn()}
				stacks={stacks}
				selectedStack={stacks[0]}
				onSelectStack={vi.fn()}
				serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
				serverOnlineMap={new Map([["s1", true]])}
				{...props}
			/>
		</MemoryRouter>,
	);
}

describe("StackSheet", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockCanManage.mockReturnValue(true);
		mockCanViewContainers.mockReturnValue(true);
		mockValidateMutateAsync.mockResolvedValue({ valid: true, errors: [] });
		mockUpdateMutateAsync.mockResolvedValue({
			id: "st1",
			server: "s1",
			name: "api",
			status: "running",
		});
		mockStreamComposeOp.mockResolvedValue(undefined);
		mockUseComposeStack.mockReturnValue({
			data: {
				...stacks[0],
				yaml_content:
					"services:\n  web:\n    image: api:2.8.1\n  worker:\n    image: api:2.8.1\nvolumes:\n  prod-uploads:\nnetworks:\n  proxy:\n",
				updated: "2026-12-01T10:00:00Z",
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		mockUseCollection.mockReturnValue({
			data: { items: twoContainers },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
	});

	it("renders services metadata, containers, compose summary, and stepping counter", () => {
		renderSheet();
		expect(screen.getByText(/1 of 2 stacks/)).toBeInTheDocument();
		expect(screen.getByText("api-web-1")).toBeInTheDocument();
		expect(screen.getByText("api-worker")).toBeInTheDocument();
		expect(screen.getByText("Managed in Dockeeper")).toBeInTheDocument();
		expect(screen.getByText("prod-uploads")).toBeInTheDocument();
	});

	it("requires explicit confirmation before running compose down (#32)", async () => {
		renderSheet();
		fireEvent.click(screen.getByRole("button", { name: /^Down$/i }));
		expect(mockStreamComposeOp).not.toHaveBeenCalled();
		expect(screen.getByText("Run compose down on api?")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Run down" }));
		await waitFor(() =>
			expect(mockStreamComposeOp).toHaveBeenCalledWith(
				"st1",
				"down",
				expect.any(Function),
				expect.any(AbortSignal),
			),
		);
	});

	it("requires confirmation before deleting stack", async () => {
		const user = userEvent.setup();
		renderSheet();
		await user.click(screen.getByRole("button", { name: "More actions" }));
		await user.click(await screen.findByText("Delete stack…"));
		expect(screen.getByText("Delete the api stack?")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Delete stack" }));
		expect(mockDeleteMutate).toHaveBeenCalledWith("st1", expect.any(Object));
	});

	it("blocks header Up when YAML has unsaved edits and runs Validate -> Save -> Up on Save and up", async () => {
		renderSheet();
		fireEvent.click(screen.getByRole("tab", { name: /Compose file/i }));
		const editor = screen.getByLabelText("Compose YAML editor");
		fireEvent.change(editor, { target: { value: "services:\n  web:\n    image: api:2.8.2\n" } });

		expect(screen.getByText(/Edited/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: /^Up$/i }));
		expect(toastMock.error).toHaveBeenCalledWith(
			"Save or discard your YAML edits before running Up, or use Save and up.",
		);
		expect(mockStreamComposeOp).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "Save and up" }));
		await waitFor(() => expect(mockValidateMutateAsync).toHaveBeenCalled());
		await waitFor(() =>
			expect(mockUpdateMutateAsync).toHaveBeenCalledWith({
				id: "st1",
				yaml_content: "services:\n  web:\n    image: api:2.8.2\n",
			}),
		);
		await waitFor(() =>
			expect(mockStreamComposeOp).toHaveBeenCalledWith(
				"st1",
				"up",
				expect.any(Function),
				expect.any(AbortSignal),
			),
		);
	});

	it("renders Compose file read-only for imported stacks", () => {
		mockUseComposeStack.mockReturnValue({
			data: { ...stacks[1], yaml_content: "services:\n  app:\n    image: node:20\n", updated: "" },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		renderSheet({ selectedStack: stacks[1] });
		fireEvent.click(screen.getByRole("tab", { name: /Compose file/i }));
		expect(
			screen.getByText(/Imported from host — Up, Pull and Down use the compose file on the host/i),
		).toBeInTheDocument();
		expect(screen.getByLabelText("Compose YAML editor")).toHaveAttribute("readonly");
		expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
	});

	it("treats the containers of the stack as unknown without containers.view", () => {
		mockCanViewContainers.mockReturnValue(false);
		mockUseCollection.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		renderSheet();

		expect(mockUseCollection).toHaveBeenCalledWith(
			"containers",
			expect.objectContaining({ enabled: false }),
		);
		expect(screen.getByText("Couldn't load containers")).toBeInTheDocument();
		expect(screen.getByText("Missing containers.view")).toBeInTheDocument();
		expect(screen.queryByText("No containers running")).not.toBeInTheDocument();
		expect(screen.getByText(/— containers · 3 services/)).toBeInTheDocument();
		expect(screen.queryByText(/running · 0/)).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Retry/i })).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole("tab", { name: /Logs/i }));
		expect(screen.getByText("Missing containers.view")).toBeInTheDocument();
		expect(screen.queryByText(/No containers in this stack/i)).not.toBeInTheDocument();
	});

	it("switches Logs tab between empty, single LogViewer, and MultiLogViewer", () => {
		mockUseCollection.mockReturnValue({
			data: { items: null },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		const { rerender } = renderSheet();
		fireEvent.click(screen.getByRole("tab", { name: /Logs/i }));
		expect(screen.getByText(/No containers in this stack/i)).toBeInTheDocument();

		mockUseCollection.mockReturnValue({
			data: { items: [twoContainers[0]] },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		rerender(
			<MemoryRouter>
				<StackSheet
					open
					onOpenChange={vi.fn()}
					stacks={stacks}
					selectedStack={stacks[0]}
					onSelectStack={vi.fn()}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", true]])}
				/>
			</MemoryRouter>,
		);
		expect(screen.getByTestId("single-log-viewer")).toBeInTheDocument();

		mockUseCollection.mockReturnValue({
			data: { items: twoContainers },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		rerender(
			<MemoryRouter>
				<StackSheet
					open
					onOpenChange={vi.fn()}
					stacks={stacks}
					selectedStack={stacks[0]}
					onSelectStack={vi.fn()}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", true]])}
				/>
			</MemoryRouter>,
		);
		expect(screen.getByTestId("multi-log-viewer")).toBeInTheDocument();
	});

	it("renders offline banner and keeps Compose file readable when server is offline", () => {
		renderSheet({ serverOnlineMap: new Map([["s1", false]]) });
		expect(screen.getByText("Last seen running")).toBeInTheDocument();
		expect(screen.getByText(/TakeFlow PROD went offline/i)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Up$/i })).toBeDisabled();
		fireEvent.click(screen.getByRole("tab", { name: /Compose file/i }));
		expect(screen.getByLabelText("Compose YAML editor")).toBeInTheDocument();
	});

	it("renders removed-while-open state with Next stack and Close", () => {
		const removedStack: ComposeStackSummary = {
			...stacks[0],
			id: "deleted-id",
			name: "legacy",
		};
		renderSheet({ selectedStack: removedStack });
		expect(screen.getByText("Deleted")).toBeInTheDocument();
		expect(screen.getByText("legacy was deleted")).toBeInTheDocument();
		expect(screen.getByText("Next stack")).toBeInTheDocument();
	});

	it("gates mutating controls when user lacks compose.manage", () => {
		mockCanManage.mockReturnValue(false);
		renderSheet();
		expect(screen.getByRole("button", { name: /^Up$/i })).toBeDisabled();
		expect(screen.getByRole("button", { name: /^Pull$/i })).toBeDisabled();
		expect(screen.getByRole("button", { name: /^Down$/i })).toBeDisabled();
		fireEvent.click(screen.getByRole("tab", { name: /Compose file/i }));
		expect(screen.getByLabelText("Compose YAML editor")).toHaveAttribute("readonly");
		expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Save and up" })).not.toBeInTheDocument();
	});
});
