import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectDialog } from "../connect-dialog";
import { DisconnectDialog } from "../disconnect-dialog";
import { RemoveNetworkDialog } from "../remove-network-dialog";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const fetchMock = vi.fn();
const network = { id: "n1", name: "api_default", driver: "bridge", subnet: "172.19.0.0/16" };
const containers = [{ id: "c1", name: "checkout-web-1" }];

function renderWithClient(node: React.ReactNode) {
	return render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
}

describe("network dialogs", () => {
	beforeEach(() => {
		fetchMock.mockReset();
		fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
		vi.stubGlobal("fetch", fetchMock);
	});
	afterEach(() => vi.unstubAllGlobals());

	it("connects the picked container", async () => {
		const user = userEvent.setup();
		const onClose = vi.fn();
		renderWithClient(
			<ConnectDialog
				network={network as never}
				serverName="TakeFlow PROD"
				containers={containers as never[]}
				onClose={onClose}
			/>,
		);

		expect(screen.getByText("to api_default · TakeFlow PROD")).toBeInTheDocument();
		expect(
			screen.getByText("Lists containers on TakeFlow PROD that aren't on api_default yet."),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();

		await user.click(screen.getByRole("combobox", { name: /Container/ }));
		await user.click(screen.getByRole("option", { name: "checkout-web-1" }));
		await user.click(screen.getByRole("button", { name: "Connect" }));

		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/dk/networks/n1/connect");
		expect(JSON.parse(fetchMock.mock.calls[0]?.[1].body)).toEqual({ container_id: "c1" });
	});

	it("warns before disconnecting and keeps the error on screen", async () => {
		const user = userEvent.setup();
		fetchMock.mockResolvedValue({ ok: false, json: async () => ({ error: "endpoint busy" }) });
		const onClose = vi.fn();
		renderWithClient(
			<DisconnectDialog
				network={network as never}
				serverName="TakeFlow PROD"
				containers={containers as never[]}
				onClose={onClose}
			/>,
		);

		expect(screen.getByText("from api_default · TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("Lists only containers connected to api_default.")).toBeInTheDocument();
		await user.click(screen.getByRole("combobox", { name: /Container/ }));
		await user.click(screen.getByRole("option", { name: "checkout-web-1" }));
		expect(
			screen.getByText(
				"checkout-web-1 stops reaching the other containers on api_default right away. Its other networks stay as they are.",
			),
		).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Disconnect" }));

		expect(await screen.findByText("endpoint busy")).toBeInTheDocument();
		expect(onClose).not.toHaveBeenCalled();
	});

	it("confirms the removal with what the network holds", async () => {
		const user = userEvent.setup();
		const onClose = vi.fn();
		renderWithClient(
			<RemoveNetworkDialog
				network={network as never}
				serverName="TakeFlow PROD"
				connected={0}
				onClose={onClose}
			/>,
		);

		expect(screen.getByRole("dialog", { name: "Remove api_default?" })).toBeInTheDocument();
		expect(screen.getByText("bridge · TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("None connected")).toBeInTheDocument();
		expect(screen.getByText("172.19.0.0/16")).toBeInTheDocument();
		expect(
			screen.getByText("Docker deletes the network from TakeFlow PROD. This can't be undone."),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Remove network" }));

		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/dk/networks/n1");
	});
});
