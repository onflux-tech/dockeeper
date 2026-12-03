import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { LogViewer } from "../log-viewer";
import { EnvEditor } from "../env-editor";
import { TerminalView } from "@/components/terminal/terminal-view";
import ContainerDetailPage from "@/pages/container-detail";

const mockUseContainerLogs = vi.fn();
const mockUseTerminal = vi.fn();
const mockUseRecord = vi.fn();
const mockClear = vi.fn();
const mockToggleSearch = vi.fn();

vi.mock("@/hooks/use-container-logs", () => ({
	useContainerLogs: (...args: unknown[]) => mockUseContainerLogs(...args),
}));

vi.mock("@/hooks/use-terminal", () => ({
	useTerminal: (...args: unknown[]) => mockUseTerminal(...args),
}));

vi.mock("@/hooks/use-record", () => ({
	useRecord: (...args: unknown[]) => mockUseRecord(...args),
}));

vi.mock("@/hooks/use-realtime", () => ({
	useRealtime: () => {},
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: [] }),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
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

vi.mock("@/components/tag-selector", () => ({
	TagSelector: () => <div data-testid="tag-selector" />,
}));

vi.mock("@/components/cascade-delete-dialog", () => ({
	CascadeDeleteDialog: () => null,
}));

vi.mock("@/components/server/image-updates-dialogs", () => ({
	UpdateHistoryDialog: ({ open }: { open: boolean }) =>
		open ? <div data-testid="update-history-dialog" /> : null,
}));

describe("Task 5 container tabs & detail", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUseContainerLogs.mockReturnValue({
			lines: [],
			connected: true,
			paused: false,
			bufferedCount: 0,
			pause: vi.fn(),
			resume: vi.fn(),
			clear: vi.fn(),
		});
		mockUseTerminal.mockReturnValue({
			containerRef: vi.fn(),
			connected: true,
			searchVisible: false,
			searchQuery: "",
			setSearchQuery: vi.fn(),
			toggleSearch: mockToggleSearch,
			findNext: vi.fn(),
			findPrevious: vi.fn(),
			clear: mockClear,
		});
		mockUseRecord.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch: vi.fn(),
		});
	});

	it("LogViewer passes since option and shows waiting hint", () => {
		render(<LogViewer containerId="c1" containerName="postgres-main" />);
		expect(mockUseContainerLogs).toHaveBeenCalledWith("c1", expect.objectContaining({ since: "" }));
		expect(screen.getByText("Waiting for logs...")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "stdout" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "stderr" })).toBeInTheDocument();
	});

	it("EnvEditor supports Paste .env, recreate confirm, and non-loading fallback", () => {
		const { rerender } = render(<EnvEditor container={undefined} isLoading={false} />);
		expect(screen.getByText("Environment variables unavailable.")).toBeInTheDocument();

		rerender(
			<EnvEditor
				isLoading={false}
				container={
					{
						id: "c1",
						name: "postgres-main",
						env_vars: ["POSTGRES_USER=old"],
					} as never
				}
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: /Paste \.env/i }));
		fireEvent.change(screen.getByPlaceholderText(/POSTGRES_USER=takeflow/), {
			target: { value: "POSTGRES_USER=takeflow\nTZ=America/Sao_Paulo" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Apply variables" }));

		fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		expect(screen.getByText("Confirm Environment Update")).toBeInTheDocument();
	});

	it("TerminalView renders Clear, Ctrl+F search trigger, and footerNote", () => {
		render(
			<TerminalView
				containerId="c1"
				footerNote="2 sessions on postgres-main · they end when the sheet closes"
			/>,
		);

		fireEvent.click(screen.getByRole("button", { name: /Clear/i }));
		expect(mockClear).toHaveBeenCalledTimes(1);

		fireEvent.keyDown(window, { key: "f", ctrlKey: true });
		expect(mockToggleSearch).toHaveBeenCalledTimes(1);

		expect(
			screen.getByText("2 sessions on postgres-main · they end when the sheet closes"),
		).toBeInTheDocument();
	});

	it("ContainerDetailPage renders QueryState error instead of infinite skeleton", () => {
		render(
			<MemoryRouter initialEntries={["/containers/c1"]}>
				<Routes>
					<Route path="/containers/:id" element={<ContainerDetailPage />} />
				</Routes>
			</MemoryRouter>,
		);

		expect(screen.getByText("Couldn't load container")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
	});

	it("ContainerDetailPage exposes View update history in overflow menu", () => {
		mockUseRecord.mockReturnValue({
			data: { id: "c1", name: "postgres-main", image: "postgres:16", status: "running" },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});

		render(
			<MemoryRouter initialEntries={["/containers/c1"]}>
				<Routes>
					<Route path="/containers/:id" element={<ContainerDetailPage />} />
				</Routes>
			</MemoryRouter>,
		);

		fireEvent.keyDown(screen.getByRole("button", { name: "Actions" }), { key: "Enter" });
		fireEvent.click(screen.getByText("View update history"));
		expect(screen.getByTestId("update-history-dialog")).toBeInTheDocument();
	});
});
