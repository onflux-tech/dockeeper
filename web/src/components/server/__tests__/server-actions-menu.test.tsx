import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerRecord } from "@/types/pocketbase";
import { ServerActionsMenu } from "../server-actions-menu";

const mocks = vi.hoisted(() => ({
	canManageServers: true,
	canViewEvents: true,
	installCommand: "curl -fsSL https://dock.test/api/dk/agent/install/quick?token=abc123 | sh",
	copy: vi.fn(),
	mutate: vi.fn(),
	deleteServer: vi.fn(),
	installEnabled: [] as (boolean | undefined)[],
	navigate: vi.fn(),
}));

vi.mock("react-router", async () => {
	const actual = await vi.importActual<typeof import("react-router")>("react-router");
	return { ...actual, useNavigate: () => mocks.navigate };
});

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => {
		if (capability === "events.view") return mocks.canViewEvents;
		if (capability === "servers.manage") return mocks.canManageServers;
		return true;
	},
}));

vi.mock("@/hooks/use-servers", () => ({
	useInstallScript: (_id: string, _mode: string, enabled?: boolean) => {
		mocks.installEnabled.push(enabled);
		return {
			data: { mode: "docker", command: mocks.installCommand },
			refetch: async () => ({ data: { mode: "docker", command: mocks.installCommand } }),
		};
	},
	useUpdateServer: () => ({ mutate: mocks.mutate, isPending: false }),
	useDeleteServer: () => ({ mutateAsync: mocks.deleteServer, isPending: false }),
}));

vi.mock("@/hooks/use-pinned-servers", () => ({
	usePinnedServers: () => ({ pinned: [], isPinned: () => false, toggle: vi.fn() }),
}));

vi.mock("@/components/cascade-delete-dialog", () => ({
	CascadeDeleteDialog: (props: Record<string, unknown>) =>
		props.open ? (
			<div data-testid="delete-dialog">
				<button type="button" onClick={() => (props.onConfirm as () => void)()}>
					Confirm delete mock
				</button>
			</div>
		) : null,
}));

vi.mock("../edit-server-dialog", () => ({
	EditServerDialog: (props: Record<string, unknown>) =>
		props.open ? <div data-testid="edit-dialog" /> : null,
}));

const serverFixture = {
	id: "srv1",
	name: "TakeFlow PROD",
	orchestrator: "docker",
	agent_version: "0.10.0",
} as ServerRecord;

async function openMenu() {
	const user = userEvent.setup();
	Object.defineProperty(navigator, "clipboard", {
		value: { writeText: mocks.copy },
		configurable: true,
	});
	render(
		<MemoryRouter>
			<ServerActionsMenu server={serverFixture} />
		</MemoryRouter>,
	);
	await user.click(screen.getByRole("button", { name: "Server actions" }));
	return user;
}

describe("ServerActionsMenu", () => {
	beforeEach(() => {
		mocks.copy.mockClear();
		mocks.deleteServer.mockReset();
		mocks.deleteServer.mockResolvedValue({});
		mocks.navigate.mockClear();
		mocks.installEnabled = [];
		mocks.canManageServers = true;
		mocks.canViewEvents = true;
	});

	it("shows the five items of the menu", async () => {
		await openMenu();

		expect(screen.getByText("Edit server…")).toBeInTheDocument();
		expect(screen.getByText("Name, description, view scope, tags")).toBeInTheDocument();
		expect(screen.getByText("Pin to switcher")).toBeInTheDocument();
		expect(screen.getByText("Keeps it on top with a 1–3 shortcut")).toBeInTheDocument();
		expect(screen.getByText("Copy install command")).toBeInTheDocument();
		expect(screen.getByText("Reinstall the agent on this host")).toBeInTheDocument();
		expect(screen.getByText("View activity")).toBeInTheDocument();
		expect(screen.getByText("Events and audit for this server")).toBeInTheDocument();
		expect(screen.getByText("Delete server…")).toBeInTheDocument();
		expect(screen.getByText("Removes it and its history from Dockeeper")).toBeInTheDocument();
	});

	it("hides the activity without the events capability", async () => {
		mocks.canViewEvents = false;
		await openMenu();

		expect(screen.queryByText("View activity")).toBeNull();
	});

	it("hides server management items without servers.manage", async () => {
		mocks.canManageServers = false;
		await openMenu();

		expect(screen.queryByText("Edit server…")).toBeNull();
		expect(screen.queryByText("Copy install command")).toBeNull();
		expect(screen.queryByText("Delete server…")).toBeNull();
		expect(screen.getByText("Pin to switcher")).toBeInTheDocument();
		expect(screen.getByText("View activity")).toBeInTheDocument();
	});

	it("copies the install command with the token", async () => {
		const user = await openMenu();

		await user.click(screen.getByText("Copy install command"));

		expect(mocks.copy).toHaveBeenCalledWith(mocks.installCommand);
	});

	it("opens the edit dialog and deletes the server on confirm", async () => {
		const user = await openMenu();
		expect(mocks.installEnabled[0]).toBe(false);
		expect(mocks.installEnabled.at(-1)).toBe(true);

		await user.click(screen.getByText("Edit server…"));
		expect(screen.getByTestId("edit-dialog")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Server actions" }));
		await user.click(screen.getByText("Delete server…"));
		expect(screen.getByTestId("delete-dialog")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Confirm delete mock" }));
		expect(mocks.deleteServer).toHaveBeenCalledWith("srv1");
		expect(mocks.navigate).toHaveBeenCalledWith("/servers");
	});
});
