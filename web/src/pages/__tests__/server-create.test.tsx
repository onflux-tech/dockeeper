import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useHasCapability } from "@/hooks/use-permissions";
import {
	useInstallScript,
	useProvisionServer,
	useQuickInstallCommand,
	useServers,
	useUpdateServer,
} from "@/hooks/use-servers";
import { AddServerSheet } from "../server-create";
import type { ServerRecord } from "@/types/pocketbase";

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: vi.fn(() => true),
}));
vi.mock("@/hooks/use-servers", () => ({
	useProvisionServer: vi.fn(),
	useUpdateServer: vi.fn(),
	useInstallScript: vi.fn(),
	useQuickInstallCommand: vi.fn(),
	useServers: vi.fn(),
}));

const NAMED_COMMAND = "curl -sSL 'https://m.test/i?token=named-secret' | sudo bash";
const DOCKER_COMMAND = "agent install --token=docker-secret";
const QUICK_COMMAND = "curl -sSL 'https://m.test/quick?token=global-secret' | sudo bash";
const writeText = vi.fn().mockResolvedValue(undefined);

const provisionedServer = {
	id: "s1",
	name: "edge-01",
	status: "pending",
	os: "linux",
	arch: "amd64",
	docker_version: "27.3.1",
	agent_version: "0.10.0",
	cpu_cores: 4,
	mem_total: 7.8 * 1024 ** 3,
	view_scope: "auto",
} as ServerRecord;

function renderSheet(initialMode: "named" | "quick" = "named") {
	return render(
		<MemoryRouter initialEntries={["/servers/create"]}>
			<Routes>
				<Route
					path="/servers/create"
					element={<AddServerSheet open onOpenChange={() => {}} initialMode={initialMode} />}
				/>
				<Route path="/servers/:id" element={<div>server detail</div>} />
			</Routes>
		</MemoryRouter>,
	);
}

function provisionWith(mutate: ReturnType<typeof vi.fn>) {
	const call = mutate.mock.calls[0] as [
		{ name: string; description?: string },
		{ onSuccess: (data: { id: string; name: string }) => void },
	];
	act(() => call[1].onSuccess({ id: "s1", name: "edge-01" }));
}

describe("AddServerSheet", () => {
	let provision: {
		mutate: ReturnType<typeof vi.fn>;
		isPending: boolean;
		isError: boolean;
		error: Error | null;
	};
	let update: { mutate: ReturnType<typeof vi.fn>; isPending: boolean };
	let installScript: {
		data?: { command: string };
		isLoading: boolean;
		isError: boolean;
		refetch: ReturnType<typeof vi.fn>;
	};

	beforeEach(() => {
		vi.mocked(useHasCapability).mockReturnValue(true);
		provision = { mutate: vi.fn(), isPending: false, isError: false, error: null };
		update = { mutate: vi.fn(), isPending: false };
		installScript = {
			data: { command: NAMED_COMMAND },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		};
		vi.mocked(useProvisionServer).mockReturnValue(provision as never);
		vi.mocked(useUpdateServer).mockReturnValue(update as never);
		vi.mocked(useInstallScript).mockImplementation(((_id: string, mode: "binary" | "docker") => ({
			...installScript,
			data: { command: mode === "docker" ? DOCKER_COMMAND : NAMED_COMMAND },
		})) as never);
		vi.mocked(useQuickInstallCommand).mockReturnValue({
			data: { command: QUICK_COMMAND },
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		} as never);
		vi.mocked(useServers).mockReturnValue({ data: [] } as never);
		vi.mocked(useQuickInstallCommand).mockClear();
		Object.defineProperty(navigator, "clipboard", {
			value: { writeText },
			configurable: true,
		});
		writeText.mockClear();
	});

	it("requires a name and provisions the server", async () => {
		const user = userEvent.setup();
		renderSheet();

		expect(vi.mocked(useQuickInstallCommand)).toHaveBeenLastCalledWith(false);

		const create = screen.getByRole("button", { name: "Create server" });
		expect(create).toBeDisabled();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.type(screen.getByLabelText(/Description/), "Edge proxy");
		expect(create).toBeEnabled();

		await user.click(create);
		expect(provision.mutate).toHaveBeenCalledWith(
			{ name: "edge-01", description: "Edge proxy" },
			expect.any(Object),
		);

		provisionWith(provision.mutate);
		expect(screen.getByText("How the agent runs")).toBeInTheDocument();
		expect(screen.getByText("Run this on edge-01")).toBeInTheDocument();
		expect(screen.getAllByText("edge-01 is pending").length).toBeGreaterThan(0);
		expect(screen.getByRole("button", { name: "Open edge-01" })).toBeDisabled();
	});

	it("shows a provision error inline", () => {
		provision.isError = true;
		provision.error = new Error("Name already taken");
		renderSheet();

		expect(screen.getByText("Name already taken")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Create server" })).toBeDisabled();
	});

	it("edits the provisioned name with PATCH instead of provisioning again", async () => {
		const user = userEvent.setup();
		renderSheet();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.click(screen.getByRole("button", { name: "Create server" }));
		provisionWith(provision.mutate);

		await user.click(screen.getByRole("button", { name: "Edit" }));
		const nameInput = screen.getByLabelText("Server name");
		await user.clear(nameInput);
		await user.type(nameInput, "edge-02");
		await user.click(screen.getByRole("button", { name: "Save" }));

		expect(update.mutate).toHaveBeenCalledWith(
			{ id: "s1", name: "edge-02", description: "", view_scope: "auto" },
			expect.any(Object),
		);
		expect(provision.mutate).toHaveBeenCalledTimes(1);
	});

	it("masks the token but copies the full command", async () => {
		const user = userEvent.setup();
		renderSheet();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.click(screen.getByRole("button", { name: "Create server" }));
		provisionWith(provision.mutate);

		expect(screen.getByText(/token=••••••••/)).toBeInTheDocument();
		expect(screen.queryByText(/named-secret/)).not.toBeInTheDocument();

		Object.defineProperty(navigator, "clipboard", {
			value: { writeText },
			configurable: true,
		});
		const copy = screen.getByRole("button", { name: "Copy" });
		fireEvent.click(copy);
		expect(writeText).toHaveBeenCalledWith(NAMED_COMMAND);
	});

	it("switches the install mode to Docker", async () => {
		const user = userEvent.setup();
		renderSheet();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.click(screen.getByRole("button", { name: "Create server" }));
		provisionWith(provision.mutate);

		await user.click(screen.getByRole("button", { name: /Docker container/ }));

		expect(screen.getByText(/--token=••••••••/)).toBeInTheDocument();
		expect(screen.getByText(/docker logs -f dockeeper-agent/)).toBeInTheDocument();
		expect(vi.mocked(useInstallScript)).toHaveBeenLastCalledWith("s1", "docker");
	});

	it("shows the install error with retry", async () => {
		const user = userEvent.setup();
		installScript = { isLoading: false, isError: true, refetch: vi.fn() };
		renderSheet();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.click(screen.getByRole("button", { name: "Create server" }));
		provisionWith(provision.mutate);

		expect(screen.getByText("Couldn't load the install command.")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(installScript.refetch).toHaveBeenCalled();
	});

	it("does not mark a same-name server as this one", async () => {
		vi.mocked(useServers).mockReturnValue({
			data: [{ ...provisionedServer, id: "other", status: "online" }],
		} as never);
		const user = userEvent.setup();
		renderSheet();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.click(screen.getByRole("button", { name: "Create server" }));
		provisionWith(provision.mutate);

		expect(screen.getByRole("button", { name: "Open edge-01" })).toBeDisabled();
	});

	it("marks the server connected by id and opens the detail", async () => {
		vi.mocked(useServers).mockReturnValue({
			data: [{ ...provisionedServer, status: "online" }],
		} as never);
		const user = userEvent.setup();
		renderSheet();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.click(screen.getByRole("button", { name: "Create server" }));
		provisionWith(provision.mutate);

		expect(screen.getByText("edge-01 connected")).toBeInTheDocument();
		expect(
			screen.getByText("linux/amd64 · Docker 27.3.1 · agent 0.10.0 · 4 cores · 7.8 GB RAM"),
		).toBeInTheDocument();

		const open = screen.getByRole("button", { name: "Open edge-01" });
		expect(open).toBeEnabled();
		await user.click(open);
		expect(screen.getByText("server detail")).toBeInTheDocument();
	});

	it("keeps the pending server when switching to Quick install", async () => {
		const user = userEvent.setup();
		renderSheet();

		await user.type(screen.getByLabelText("Server name"), "edge-01");
		await user.click(screen.getByRole("button", { name: "Create server" }));
		provisionWith(provision.mutate);

		await user.click(screen.getByRole("button", { name: "Quick install" }));
		expect(screen.getByText(/One command for any number of servers/)).toBeInTheDocument();
		expect(vi.mocked(useQuickInstallCommand)).toHaveBeenLastCalledWith(true);

		await user.click(screen.getByRole("button", { name: "Name it first" }));
		expect(screen.getByText("Run this on edge-01")).toBeInTheDocument();
	});

	it("renders the Quick install content and gates the settings link", () => {
		vi.mocked(useHasCapability).mockImplementation((capability) => capability !== "settings.view");
		renderSheet("quick");

		expect(screen.getByText(/One command for any number of servers/)).toBeInTheDocument();
		expect(screen.getByText(/token=••••••••/)).toBeInTheDocument();
		expect(screen.getByText("Anyone with this command can enroll a server")).toBeInTheDocument();
		expect(screen.getByText(/The global token is rejected for its hostname/)).toBeInTheDocument();
		expect(screen.getByText("When to use which")).toBeInTheDocument();
		expect(screen.queryByText(/Open Settings › System/)).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Create server" })).not.toBeInTheDocument();
		expect(screen.getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0);
	});

	it("shows the settings link with settings.view", () => {
		vi.mocked(useHasCapability).mockReturnValue(true);
		renderSheet("quick");

		expect(screen.getByRole("link", { name: /Open Settings › System/ })).toBeInTheDocument();
	});
});
