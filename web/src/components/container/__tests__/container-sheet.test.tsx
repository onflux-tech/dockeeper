import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { ContainerSheet } from "../container-sheet";
import type { ContainerRecord } from "@/types/pocketbase";

const mockUseRecord = vi.fn();

vi.mock("@/hooks/use-record", () => ({
	useRecord: (...args: unknown[]) => mockUseRecord(...args),
}));

vi.mock("@/hooks/use-container-metrics", () => ({
	useContainerMetrics: () => ({ data: [], isLoading: false }),
}));

vi.mock("@/hooks/use-container-logs", () => ({
	useContainerLogs: () => ({
		lines: [],
		connected: true,
		paused: false,
		bufferedCount: 0,
		pause: vi.fn(),
		resume: vi.fn(),
		clear: vi.fn(),
	}),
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

const mockCan = vi.fn<(capability: string) => boolean>();

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => mockCan(capability),
}));

vi.mock("@/components/tag-selector", () => ({
	TagSelector: ({ onTagClick }: { onTagClick?: (name: string) => void }) => (
		<button type="button" onClick={() => onTagClick?.("critical")}>
			tag-chip
		</button>
	),
}));

vi.mock("@/components/cascade-delete-dialog", () => ({
	CascadeDeleteDialog: ({ open, serverName }: { open: boolean; serverName?: string }) =>
		open ? <div data-testid="remove-dialog" data-server-name={serverName} /> : null,
}));

vi.mock("@/components/server/image-updates-dialogs", () => ({
	UpdateHistoryDialog: () => null,
}));

const containers: ContainerRecord[] = [
	{
		id: "c1",
		server: "s1",
		container_id: "abc123",
		name: "postgres-main",
		image: "postgres:16",
		status: "running",
		update_available: true,
		labels: { "com.docker.compose.project": "data" },
	} as unknown as ContainerRecord,
	{
		id: "c2",
		server: "s1",
		container_id: "def456",
		name: "redis-cache",
		image: "redis:7",
		status: "exited",
		update_available: false,
	} as unknown as ContainerRecord,
];

describe("ContainerSheet", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockCan.mockImplementation(() => true);
		mockUseRecord.mockImplementation((_col: string, id?: string) => ({
			data: id ? containers.find((c) => c.id === id) : undefined,
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		}));
	});

	it("renders container header, Update Available badge, and steps with Next button", () => {
		const onSelectContainer = vi.fn();
		render(
			<MemoryRouter>
				<ContainerSheet
					open={true}
					onOpenChange={vi.fn()}
					containers={containers}
					selectedContainer={containers[0]}
					onSelectContainer={onSelectContainer}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", true]])}
				/>
			</MemoryRouter>,
		);

		expect(screen.getAllByText("postgres-main").length).toBeGreaterThanOrEqual(1);
		expect(screen.getByText("Update Available")).toBeInTheDocument();
		expect(screen.getByText("1 of 2")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Next container" }));
		expect(onSelectContainer).toHaveBeenCalledWith(containers[1]);
	});

	it.each([
		{ capability: true, tabs: 1 },
		{ capability: false, tabs: 0 },
	])("offers the Terminal tab only with containers.manage: $capability", ({ capability, tabs }) => {
		mockCan.mockImplementation((name) => name !== "containers.manage" || capability);
		render(
			<MemoryRouter>
				<ContainerSheet
					open={true}
					onOpenChange={vi.fn()}
					containers={containers}
					selectedContainer={containers[0]}
					onSelectContainer={vi.fn()}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", true]])}
				/>
			</MemoryRouter>,
		);

		expect(screen.queryAllByText("Terminal")).toHaveLength(tabs);
		expect(screen.getByText("Logs")).toBeInTheDocument();
	});

	it("shows offline banner and disables runtime actions when server is offline", () => {
		render(
			<MemoryRouter>
				<ContainerSheet
					open={true}
					onOpenChange={vi.fn()}
					containers={containers}
					selectedContainer={containers[0]}
					onSelectContainer={vi.fn()}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", false]])}
				/>
			</MemoryRouter>,
		);

		expect(screen.getByText(/TakeFlow PROD went offline/i)).toBeInTheDocument();
		expect(screen.getByText("Logs unavailable while offline")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Restart/i })).toBeDisabled();
		expect(screen.getByRole("button", { name: /Stop/i })).toBeDisabled();
	});

	it("shows Removed state with Next container button when selected container disappears", () => {
		const removed = {
			id: "c-gone",
			server: "s1",
			name: "old-worker",
			image: "worker:1",
			status: "running",
		} as unknown as ContainerRecord;

		render(
			<MemoryRouter>
				<ContainerSheet
					open={true}
					onOpenChange={vi.fn()}
					containers={containers}
					selectedContainer={removed}
					onSelectContainer={vi.fn()}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", true]])}
				/>
			</MemoryRouter>,
		);

		expect(screen.getByText("Removed")).toBeInTheDocument();
		expect(screen.getByText("old-worker was removed")).toBeInTheDocument();
		expect(screen.getAllByRole("button", { name: "Next container" }).length).toBeGreaterThanOrEqual(
			1,
		);
	});

	it("shows QueryState error when useRecord fails even when opened from list", () => {
		mockUseRecord.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch: vi.fn(),
		});

		render(
			<MemoryRouter>
				<ContainerSheet
					open={true}
					onOpenChange={vi.fn()}
					containers={containers}
					selectedContainer={containers[0]}
					onSelectContainer={vi.fn()}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", true]])}
				/>
			</MemoryRouter>,
		);

		expect(screen.getByText("Couldn't load postgres-main")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
	});
	it("passes the server name to the remove dialog", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter>
				<ContainerSheet
					open={true}
					onOpenChange={vi.fn()}
					containers={containers}
					selectedContainer={containers[0]}
					onSelectContainer={vi.fn()}
					serverNameMap={new Map([["s1", "TakeFlow PROD"]])}
					serverOnlineMap={new Map([["s1", true]])}
				/>
			</MemoryRouter>,
		);

		expect(screen.queryByTestId("remove-dialog")).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "More actions" }));
		await user.click(await screen.findByRole("menuitem", { name: /Remove/ }));

		expect(screen.getByTestId("remove-dialog")).toHaveAttribute(
			"data-server-name",
			"TakeFlow PROD",
		);
	});
});
