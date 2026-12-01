import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerRecord } from "@/types/pocketbase";
import { ServersTable } from "../servers-table";

const server = {
	id: "s1",
	name: "alpha",
	status: "online",
	os: "linux",
	arch: "amd64",
	agent_version: "0.10.0",
	orchestrator: "docker",
	current_cpu: 42,
	current_ram: 55,
	current_disk: 61,
	uptime_seconds: 90_061,
	last_seen: new Date(2026, 10, 30, 14, 2).toISOString(),
} as ServerRecord;

function renderTable(overrides: Partial<React.ComponentProps<typeof ServersTable>> = {}) {
	const props = {
		servers: [server],
		byServer: { s1: 3 } as Record<string, number>,
		containersPending: false,
		containersError: false,
		pending: false,
		error: false,
		canViewServers: true,
		onRetry: vi.fn(),
		...overrides,
	};
	const view = render(
		<MemoryRouter>
			<ServersTable {...props} />
		</MemoryRouter>,
	);
	return { ...props, container: view.container };
}

describe("ServersTable", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 10, 30, 18, 12));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("renders the server metrics, containers and uptime", () => {
		renderTable();

		expect(screen.getByText("alpha")).toBeInTheDocument();
		expect(screen.getByText("linux/amd64 · 0.10.0")).toBeInTheDocument();
		expect(screen.getByText("42%")).toBeInTheDocument();
		expect(screen.getByText("55%")).toBeInTheDocument();
		expect(screen.getByText("61%")).toBeInTheDocument();
		expect(screen.getByText("3")).toBeInTheDocument();
		expect(screen.getByText("1d")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "alpha" })).toHaveAttribute("href", "/servers/s1");
	});

	it("shows uptime in whole days", () => {
		renderTable({ servers: [{ ...server, uptime_seconds: 3_600 }] });

		expect(screen.getByText("0d")).toBeInTheDocument();
	});

	it("marks a host-only server", () => {
		renderTable({
			servers: [{ ...server, orchestrator: "none" } as ServerRecord],
			byServer: {},
		});

		expect(screen.getByText("host-only")).toBeInTheDocument();
	});

	it("marks the offline server", () => {
		renderTable({
			servers: [
				{
					...server,
					status: "offline",
					last_seen: new Date(2026, 10, 30, 14, 2).toISOString(),
				} as ServerRecord,
			],
		});

		expect(screen.getByText("since 14:02")).toBeInTheDocument();
		expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(3);
		expect(screen.getByRole("img", { name: "Offline" })).toBeInTheDocument();
	});

	it("shows the container column states", () => {
		const { unmount } = render(
			<MemoryRouter>
				<ServersTable
					servers={[server]}
					byServer={{ s1: 3 }}
					containersPending={false}
					containersError
					pending={false}
					error={false}
					canViewServers
					onRetry={vi.fn()}
				/>
			</MemoryRouter>,
		);

		expect(screen.getByText("—")).toBeInTheDocument();
		unmount();
	});

	it("shows a skeleton for pending containers", () => {
		const { container } = renderTable({ containersPending: true });

		expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
	});

	it("shows the loading state", () => {
		renderTable({ pending: true });
		expect(screen.getByRole("status")).toBeInTheDocument();
	});

	it("shows the error state with retry", async () => {
		const user = userEvent.setup();
		const props = renderTable({ error: true });

		expect(screen.getByRole("alert")).toBeInTheDocument();
		expect(
			screen.getByText("The manager didn't answer. The other sections keep working."),
		).toBeInTheDocument();
		const header = screen.getByRole("heading", { name: "Servers" }).parentElement;
		expect(within(header as HTMLElement).queryByText("1")).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(props.onRetry).toHaveBeenCalled();
	});

	it("gates the server links by capability", () => {
		renderTable({ canViewServers: false });

		expect(screen.queryByRole("link", { name: "alpha" })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: "Manage servers" })).not.toBeInTheDocument();
	});
});
