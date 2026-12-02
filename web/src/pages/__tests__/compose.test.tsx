import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import ComposePage from "../compose";
import type { ComposeStackSummary, ImportResult } from "@/hooks/use-compose";
import type { ServerRecord } from "@/types/pocketbase";

const mockUseComposeStacks = vi.fn();
const mockUseServers = vi.fn();
const mockImportMutateAsync = vi.fn();
const mockDeleteMutate = vi.fn();
const mockStreamComposeOp = vi.fn();
const mockCanManage = vi.fn();

vi.mock("@/hooks/use-compose", () => ({
	useComposeStacks: (...args: unknown[]) => mockUseComposeStacks(...args),
	useComposeStack: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
	useImportStacks: () => ({ mutateAsync: mockImportMutateAsync, isPending: false }),
	useDeleteStack: () => ({ mutate: mockDeleteMutate, isPending: false }),
	useUpdateStack: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useValidateCompose: () => ({ mutateAsync: vi.fn(), isPending: false }),
	streamComposeOp: (...args: unknown[]) => mockStreamComposeOp(...args),
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => mockUseServers(),
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: vi.fn(),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => mockCanManage(),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({
		data: { items: [] },
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	}),
}));

const servers: ServerRecord[] = [
	{ id: "s1", hostname: "TakeFlow PROD", status: "online" } as ServerRecord,
];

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
		name: "legacy",
		status: "partial",
		source: "imported",
		services_count: 2,
		deployed_at: "",
		created: "2026-11-29T10:00:00Z",
	},
];

function renderCompose(path = "/servers/s1/compose", serverId: string | undefined = "s1") {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<Routes>
				<Route path="/servers/:id/compose" element={<ComposePage serverId={serverId} />} />
				<Route path="/compose" element={<ComposePage />} />
			</Routes>
		</MemoryRouter>,
	);
}

describe("ComposePage", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockCanManage.mockReturnValue(true);
		mockStreamComposeOp.mockResolvedValue(undefined);
		mockUseServers.mockReturnValue({ data: servers, isLoading: false });
		mockUseComposeStacks.mockReturnValue({
			data: stacks,
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
	});

	it("renders stacks table and opens StackSheet from ?stack= deep link", () => {
		renderCompose("/servers/s1/compose?stack=st1");
		expect(screen.getAllByText("api").length).toBeGreaterThanOrEqual(2);
		expect(screen.getByText(/1 of 2 stacks/)).toBeInTheDocument();
	});

	it("displays per-stack import results (#34) and dismisses banner", async () => {
		const user = userEvent.setup();
		const importPayload: ImportResult = {
			imported: [
				{ id: "st1", name: "api", status: "imported", services_count: 3, services: ["web"] },
			],
			results: [
				{ id: "st1", name: "api", status: "imported", services_count: 3, services: ["web"] },
				{ id: "st2", name: "billing", status: "skipped", services_count: 1, services: [] },
				{
					name: "broken",
					status: "failed",
					services_count: 1,
					services: [],
					error: "compose config failed",
				},
			],
		};
		mockImportMutateAsync.mockResolvedValueOnce(importPayload);

		renderCompose();
		await user.click(screen.getByRole("button", { name: /Import Stacks/i }));

		expect(await screen.findByText("Import results")).toBeInTheDocument();
		expect(screen.getByText("billing")).toBeInTheDocument();
		expect(screen.getByText("broken")).toBeInTheDocument();
		expect(screen.getByText("compose config failed")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Dismiss import results" }));
		expect(screen.queryByText("Import results")).not.toBeInTheDocument();
	});

	it("shows empty notice when ImportStacks returns empty results", async () => {
		const user = userEvent.setup();
		mockImportMutateAsync.mockResolvedValueOnce({ imported: [], results: [] });

		renderCompose();
		await user.click(screen.getByRole("button", { name: /Import Stacks/i }));

		expect(await screen.findByText("No compose stacks found on host.")).toBeInTheDocument();
	});

	it("requires Down confirmation from row actions menu (#32)", async () => {
		const user = userEvent.setup();
		renderCompose();

		const menuTriggers = screen.getAllByRole("button", { name: /Stack actions for/i });
		await user.click(menuTriggers[0]);
		await user.click(await screen.findByText("Down…"));

		expect(mockStreamComposeOp).not.toHaveBeenCalled();
		expect(screen.getByText("Run compose down on api?")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Run down" }));
		await waitFor(() =>
			expect(mockStreamComposeOp).toHaveBeenCalledWith(
				"st1",
				"down",
				expect.any(Function),
				expect.any(AbortSignal),
			),
		);
	});

	it("hides mutating actions when user lacks compose.manage", async () => {
		const user = userEvent.setup();
		mockCanManage.mockReturnValue(false);
		renderCompose();

		expect(screen.queryByRole("button", { name: /Import Stacks/i })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: /Create Stack/i })).not.toBeInTheDocument();

		const menuTriggers = screen.getAllByRole("button", { name: /Stack actions for/i });
		await user.click(menuTriggers[0]);
		expect(await screen.findByText("Open stack")).toBeInTheDocument();
		expect(screen.queryByText("Down…")).not.toBeInTheDocument();
		expect(screen.queryByText("Delete stack…")).not.toBeInTheDocument();
	});

	it("renders QueryState error with retry and handles empty list", async () => {
		const refetch = vi.fn();
		const user = userEvent.setup();
		mockUseComposeStacks.mockReturnValueOnce({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch,
		});
		const { rerender } = renderCompose();
		expect(screen.getByText("Couldn't load stacks")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(refetch).toHaveBeenCalled();

		mockUseComposeStacks.mockReturnValueOnce({
			data: [],
			isLoading: false,
			isError: false,
			refetch,
		});
		rerender(
			<MemoryRouter initialEntries={["/servers/s1/compose"]}>
				<Routes>
					<Route path="/servers/:id/compose" element={<ComposePage serverId="s1" />} />
				</Routes>
			</MemoryRouter>,
		);
		expect(screen.getByText("No stacks found")).toBeInTheDocument();
	});
});
