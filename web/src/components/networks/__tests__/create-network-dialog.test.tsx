import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateNetworkDialog } from "../create-network-dialog";

const mocks = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	getFirstListItem: vi.fn(),
	listed: true,
}));

vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/pb", () => ({
	default: { collection: () => ({ getFirstListItem: mocks.getFirstListItem }) },
}));
vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: [{ id: "s1", name: "TakeFlow PROD" }] }),
}));
vi.mock("@/hooks/use-networks", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/hooks/use-networks")>()),
	useServerNetworks: () => ({
		data: mocks.listed
			? [
					{ name: "bridge", subnet: "172.17.0.0/16" },
					{ name: "api_default", subnet: "172.19.0.0/16" },
				]
			: undefined,
	}),
}));

const fetchMock = vi.fn();

function renderDialog() {
	const onOpenChange = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<CreateNetworkDialog open onOpenChange={onOpenChange} serverID="s1" />
		</QueryClientProvider>,
	);
	return onOpenChange;
}

describe("CreateNetworkDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.listed = true;
		fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
		vi.stubGlobal("fetch", fetchMock);
	});
	afterEach(() => vi.unstubAllGlobals());

	it("opens on the name field and claims no overlap check before the list arrives", async () => {
		const user = userEvent.setup();
		mocks.listed = false;
		renderDialog();

		expect(screen.getByRole("textbox", { name: /Name/ })).toHaveFocus();
		await user.type(screen.getByRole("textbox", { name: /Subnet/ }), "172.20.0.0/16");
		expect(screen.queryByText(/overlap/)).not.toBeInTheDocument();
	});

	it("keeps none off and checks the addressing while typing", async () => {
		const user = userEvent.setup();
		renderDialog();

		expect(screen.getByText("on TakeFlow PROD")).toBeInTheDocument();
		const none = screen.getByRole("radio", { name: "none" });
		expect(none).toBeDisabled();
		expect(none.closest("label")).toHaveAttribute(
			"title",
			"Docker only allows the built-in none network",
		);
		const submit = screen.getByRole("button", { name: "Create network" });
		await user.type(screen.getByRole("textbox", { name: /Name/ }), "billing_net");
		await user.type(screen.getByRole("textbox", { name: /Subnet/ }), "172.19.1.0/24");

		expect(screen.getByText("Subnet overlaps api_default (172.19.0.0/16).")).toBeInTheDocument();
		expect(submit).toBeDisabled();
	});

	it("refuses a name already on the host", async () => {
		const user = userEvent.setup();
		renderDialog();

		await user.type(screen.getByRole("textbox", { name: /Name/ }), "api_default");

		expect(
			screen.getByText("A network named api_default already exists on this host"),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Create network" })).toBeDisabled();
	});

	it("creates the network and undoes it by server and name", async () => {
		const user = userEvent.setup();
		const onOpenChange = renderDialog();

		await user.type(screen.getByRole("textbox", { name: /Name/ }), "billing_net");
		await user.click(screen.getByRole("radio", { name: "overlay" }));
		await user.click(screen.getByRole("switch", { name: "Internal" }));
		await user.type(screen.getByRole("textbox", { name: /Subnet/ }), "172.20.0.0/16");
		await user.type(screen.getByRole("textbox", { name: /Gateway/ }), "172.20.0.1");
		await user.click(screen.getByRole("button", { name: "Create network" }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({
			server_id: "s1",
			name: "billing_net",
			driver: "overlay",
			subnet: "172.20.0.0/16",
			gateway: "172.20.0.1",
			internal: true,
		});
		expect(mocks.success).toHaveBeenCalledWith(
			"Network billing_net created",
			expect.objectContaining({ duration: 10_000, description: "overlay · 172.20.0.0/16" }),
		);

		mocks.getFirstListItem.mockResolvedValue({ id: "rec1" });
		mocks.success.mock.calls[0]?.[1].action.onClick();

		await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		expect(mocks.getFirstListItem).toHaveBeenCalledWith(
			"(server = 's1') && (name = 'billing_net')",
		);
		expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/dk/networks/rec1");
		expect(fetchMock.mock.calls[1]?.[1].method).toBe("DELETE");
	});

	it("keeps a failed undo on screen", async () => {
		const user = userEvent.setup();
		renderDialog();
		await user.type(screen.getByRole("textbox", { name: /Name/ }), "billing_net");
		await user.click(screen.getByRole("button", { name: "Create network" }));
		await waitFor(() => expect(mocks.success).toHaveBeenCalled());

		mocks.getFirstListItem.mockRejectedValue(new Error("gone"));
		mocks.success.mock.calls[0]?.[1].action.onClick();

		await waitFor(() => expect(mocks.error).toHaveBeenCalled());
		expect(mocks.error).toHaveBeenCalledWith(
			expect.stringContaining("Couldn't undo"),
			expect.objectContaining({ duration: Number.POSITIVE_INFINITY, closeButton: true }),
		);
	});

	it("keeps the dialog open with the manager error", async () => {
		const user = userEvent.setup();
		fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "pool overlaps" }) });
		const onOpenChange = renderDialog();

		await user.type(screen.getByRole("textbox", { name: /Name/ }), "billing_net");
		await user.click(screen.getByRole("button", { name: "Create network" }));

		expect(await screen.findByText("pool overlaps")).toBeInTheDocument();
		expect(onOpenChange).not.toHaveBeenCalled();
	});
});
