import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateVolumeDialog } from "../create-volume-dialog";

const mocks = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	getFirstListItem: vi.fn(),
	volumes: undefined as { name: string }[] | undefined,
}));

vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/pb", () => ({
	default: { collection: () => ({ getFirstListItem: mocks.getFirstListItem }) },
}));
vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: [{ id: "s1", name: "TakeFlow PROD" }] }),
}));
vi.mock("@/hooks/use-volumes", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/hooks/use-volumes")>()),
	useServerVolumes: () => ({ data: mocks.volumes }),
}));

const fetchMock = vi.fn();

function renderDialog() {
	const onOpenChange = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<CreateVolumeDialog open onOpenChange={onOpenChange} serverID="s1" />
		</QueryClientProvider>,
	);
	return onOpenChange;
}

const body = () => JSON.parse(fetchMock.mock.calls[0]?.[1].body);

describe("CreateVolumeDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.volumes = [{ name: "data_pgdata" }];
		fetchMock.mockResolvedValue({ ok: true, status: 201, json: async () => ({ success: true }) });
		vi.stubGlobal("fetch", fetchMock);
	});
	afterEach(() => vi.unstubAllGlobals());

	it("opens on the name field and claims nothing before the list arrives", async () => {
		const user = userEvent.setup();
		mocks.volumes = undefined;
		renderDialog();
		const name = screen.getByRole("textbox", { name: /Name/ });

		expect(name).toHaveFocus();
		await user.type(name, "invoices");
		expect(screen.queryByText(/No volume named/)).not.toBeInTheDocument();
	});

	it("checks the name against the host while typing", async () => {
		const user = userEvent.setup();
		renderDialog();
		const name = screen.getByRole("textbox", { name: /Name/ });
		const submit = screen.getByRole("button", { name: "Create volume" });

		expect(screen.getByText("on TakeFlow PROD")).toBeInTheDocument();
		expect(submit).toBeDisabled();
		await user.type(name, "invoices");
		expect(screen.getByText("No volume named invoices on this host")).toBeInTheDocument();

		await user.clear(name);
		await user.type(name, "data_pgdata");
		expect(
			screen.getByText("A volume named data_pgdata already exists on this host"),
		).toBeInTheDocument();
		expect(submit).toBeDisabled();
	});

	it("creates a local volume and undoes it by server and name", async () => {
		const user = userEvent.setup();
		const onOpenChange = renderDialog();

		await user.type(screen.getByRole("textbox", { name: /Name/ }), "invoices");
		await user.click(screen.getByRole("button", { name: "Create volume" }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(body()).toEqual({ server_id: "s1", name: "invoices", driver: "local" });
		expect(mocks.success).toHaveBeenCalledWith(
			"Volume invoices created",
			expect.objectContaining({
				duration: 10_000,
				description: "TakeFlow PROD · not used by any container yet",
			}),
		);

		mocks.getFirstListItem.mockResolvedValue({ id: "vol9" });
		mocks.success.mock.calls[0]?.[1].action.onClick();

		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		expect(mocks.getFirstListItem).toHaveBeenCalledWith("(server = 's1') && (name = 'invoices')");
		expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/dk/volumes/vol9");
		expect(fetchMock.mock.calls[1]?.[1].method).toBe("DELETE");
	});

	it("keeps a failed undo on screen", async () => {
		const user = userEvent.setup();
		renderDialog();
		await user.type(screen.getByRole("textbox", { name: /Name/ }), "invoices");
		await user.click(screen.getByRole("button", { name: "Create volume" }));
		await waitFor(() => expect(mocks.success).toHaveBeenCalled());

		mocks.getFirstListItem.mockRejectedValue(new Error("gone"));
		mocks.success.mock.calls[0]?.[1].action.onClick();

		await waitFor(() => expect(mocks.error).toHaveBeenCalled());
		expect(mocks.error).toHaveBeenCalledWith(
			expect.stringContaining("Couldn't undo"),
			expect.objectContaining({ duration: Number.POSITIVE_INFINITY, closeButton: true }),
		);
	});

	it("asks for the options of nfs and tmpfs", async () => {
		const user = userEvent.setup();
		renderDialog();
		await user.type(screen.getByRole("textbox", { name: /Name/ }), "share");

		await user.click(screen.getByRole("radio", { name: "nfs" }));
		const submit = screen.getByRole("button", { name: "Create volume" });
		expect(submit).toBeDisabled();
		await user.type(screen.getByRole("textbox", { name: /Server address/ }), "10.0.0.2");
		await user.type(screen.getByRole("textbox", { name: /Export path/ }), "/srv/share");
		await user.click(submit);

		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		expect(body()).toEqual({
			server_id: "s1",
			name: "share",
			driver: "nfs",
			driver_opts: { addr: "10.0.0.2", path: "/srv/share" },
		});
	});

	it("sends the size of a tmpfs volume", async () => {
		const user = userEvent.setup();
		renderDialog();
		await user.type(screen.getByRole("textbox", { name: /Name/ }), "cache");
		await user.click(screen.getByRole("radio", { name: "tmpfs" }));

		const size = screen.getByRole("textbox", { name: /Size/ });
		await user.type(size, "12 mb");
		expect(screen.getByRole("button", { name: "Create volume" })).toBeDisabled();
		await user.clear(size);
		await user.type(size, "256m");
		await user.click(screen.getByRole("button", { name: "Create volume" }));

		await waitFor(() => expect(fetchMock).toHaveBeenCalled());
		expect(body().driver_opts).toEqual({ size: "256m" });
	});

	it("puts a conflict on the name field", async () => {
		const user = userEvent.setup();
		fetchMock.mockResolvedValue({
			ok: false,
			status: 409,
			json: async () => ({ error: "volume already exists" }),
		});
		const onOpenChange = renderDialog();

		await user.type(screen.getByRole("textbox", { name: /Name/ }), "invoices");
		await user.click(screen.getByRole("button", { name: "Create volume" }));

		expect(
			await screen.findByText("A volume named invoices already exists on this host"),
		).toBeInTheDocument();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("shows other manager errors", async () => {
		const user = userEvent.setup();
		fetchMock.mockResolvedValue({
			ok: false,
			status: 502,
			json: async () => ({ error: "no active channel for server s1" }),
		});
		renderDialog();

		await user.type(screen.getByRole("textbox", { name: /Name/ }), "invoices");
		await user.click(screen.getByRole("button", { name: "Create volume" }));

		expect(await screen.findByRole("alert")).toHaveTextContent("no active channel for server s1");
	});
});
