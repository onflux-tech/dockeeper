import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { ImageUpdatesDialog, UpdateHistoryDialog } from "../image-updates-dialogs";
import type { ContainerRecord, ServerRecord } from "@/types/pocketbase";

const mockCheckMutateAsync = vi.fn();
const mockApplyMutateAsync = vi.fn();
const mockUseUpdateHistory = vi.fn();

vi.mock("@/hooks/use-updates", () => ({
	useCheckUpdates: () => ({
		mutateAsync: mockCheckMutateAsync,
		isPending: false,
	}),
	useApplyUpdate: () => ({
		mutateAsync: mockApplyMutateAsync,
		isPending: false,
	}),
	useUpdateHistory: (...args: unknown[]) => mockUseUpdateHistory(...args),
}));

const server = {
	id: "s1",
	name: "TakeFlow PROD",
} as unknown as ServerRecord;

const containers: ContainerRecord[] = [
	{
		id: "c1",
		server: "s1",
		name: "api-web-2",
		image: "api:2.8.1",
		update_available: true,
		update_digest: "sha256:9f2c1d0abcdef",
		labels: { "com.docker.compose.project": "api" },
	} as unknown as ContainerRecord,
	{
		id: "c2",
		server: "s1",
		name: "redis",
		image: "redis:7",
		update_available: false,
	} as unknown as ContainerRecord,
];

describe("ImageUpdatesDialogs", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockCheckMutateAsync.mockResolvedValue({
			total: 2,
			results: [
				{
					container_id: "c1",
					container_name: "api-web-2",
					server_id: "s1",
					image: "api:2.8.1",
					current_digest: "sha256:41ab77e",
					remote_digest: "sha256:9f2c1d0",
					update_available: true,
				},
				{
					container_id: "c-other",
					container_name: "other-srv",
					server_id: "s2",
					image: "nginx:1",
					update_available: true,
					error: "unauthorized",
				},
			],
		});
		mockApplyMutateAsync.mockResolvedValue({ status: "completed", message: "ok" });
		mockUseUpdateHistory.mockReturnValue({
			data: [
				{
					id: "h1",
					container: "c1",
					server: "s1",
					old_image: "api:2.8.1",
					new_image: "api:2.8.1",
					status: "failed",
					started_at: "2026-12-01T14:52:00Z",
					completed_at: "2026-12-01T14:53:04Z",
					error: "health check failed after 60 s",
					created: "2026-12-01T14:52:00Z",
				},
			],
			isLoading: false,
		});
	});

	it("renders review list, filters check results by server_id, and applies update", async () => {
		render(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={containers}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		expect(screen.getByText("Image updates on TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("api-web-2")).toBeInTheDocument();
		expect(screen.getByText("stack api")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: /Check again/i }));
		await waitFor(() => expect(mockCheckMutateAsync).toHaveBeenCalled());
		expect(screen.queryByText(/other-srv/)).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Update 1" }));
		await waitFor(() => expect(mockApplyMutateAsync).toHaveBeenCalledWith("c1"));
		expect(screen.getByText("1 of 1 containers updated")).toBeInTheDocument();
	});

	it("resets selected containers when opened after containers load", () => {
		const { rerender } = render(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={false}
					onOpenChange={vi.fn()}
					server={server}
					containers={[]}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		rerender(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={containers}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		expect(screen.getByRole("button", { name: "Update 1" })).toBeEnabled();
	});

	it("preserves applyPhase done when containers prop updates while dialog is open", async () => {
		const { rerender } = render(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={containers}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		fireEvent.click(screen.getByRole("button", { name: "Update 1" }));
		await waitFor(() => expect(screen.getByText("1 of 1 containers updated")).toBeInTheDocument());

		rerender(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={[{ ...containers[0], update_available: false }, containers[1]]}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		expect(screen.getByText("1 of 1 containers updated")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "View history" })).toBeInTheDocument();
	});

	it("cancels stale apply loop when dialog closes and reopens mid-apply", async () => {
		let resolveFirst!: (v: unknown) => void;
		mockApplyMutateAsync.mockReturnValueOnce(
			new Promise((res) => {
				resolveFirst = res;
			}),
		);

		const { rerender } = render(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={containers}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		fireEvent.click(screen.getByRole("button", { name: "Update 1" }));
		expect(screen.getByText("Updating 1 containers")).toBeInTheDocument();

		rerender(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={false}
					onOpenChange={vi.fn()}
					server={server}
					containers={containers}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);
		rerender(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={containers}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		resolveFirst({ status: "completed", message: "ok" });
		await waitFor(() =>
			expect(screen.getByText("Image updates on TakeFlow PROD")).toBeInTheDocument(),
		);
	});

	it("handles checkUpdates rejection without unhandled error", async () => {
		mockCheckMutateAsync.mockRejectedValueOnce(new Error("network down"));

		render(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={containers}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);

		fireEvent.click(screen.getByRole("button", { name: /Check again/i }));
		await waitFor(() => expect(mockCheckMutateAsync).toHaveBeenCalled());
		expect(screen.getByText("Image updates on TakeFlow PROD")).toBeInTheDocument();
	});

	it("keeps a long image reference and a long update error inside the dialogs", () => {
		const image = `ghcr.io/example-org/${"very-long-name-".repeat(5)}api:2.8.1`;
		const first = containers[0] as ContainerRecord;
		const review = render(
			<MemoryRouter>
				<ImageUpdatesDialog
					open={true}
					onOpenChange={vi.fn()}
					server={server}
					containers={[{ ...first, image }]}
					canManageContainers={true}
				/>
			</MemoryRouter>,
		);
		expect(screen.getByTitle(image)).toHaveClass("line-clamp-1", "break-all");
		review.unmount();

		render(
			<UpdateHistoryDialog
				open={true}
				onOpenChange={vi.fn()}
				containerId="c1"
				containerName="api-web-2"
			/>,
		);
		expect(screen.getByText(/health check failed after 60 s/)).toHaveClass("wrap-anywhere");
	});

	it("renders UpdateHistoryDialog error state with Retry", () => {
		const refetch = vi.fn();
		mockUseUpdateHistory.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch,
		});

		render(
			<UpdateHistoryDialog
				open={true}
				onOpenChange={vi.fn()}
				containerId="c1"
				containerName="api-web-2"
			/>,
		);

		expect(screen.getByText("Couldn't load update history.")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(refetch).toHaveBeenCalledTimes(1);
	});

	it("renders UpdateHistoryDialog with duration and error", () => {
		render(
			<UpdateHistoryDialog
				open={true}
				onOpenChange={vi.fn()}
				containerId="c1"
				containerName="api-web-2"
				containerImage="api:2.8.1"
				serverName="TakeFlow PROD"
			/>,
		);

		expect(screen.getByText("Update history · api-web-2")).toBeInTheDocument();
		expect(screen.getByText("failed")).toBeInTheDocument();
		expect(screen.getByText(/took 1 m 04 s · health check failed after 60 s/)).toBeInTheDocument();
	});
});
