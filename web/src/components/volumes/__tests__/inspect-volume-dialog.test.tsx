import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InspectVolumeDialog } from "../inspect-volume-dialog";

const anonymous = "4f1c9e2a7b3d".padEnd(64, "0");

function renderDialog() {
	render(
		<QueryClientProvider
			client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
		>
			<InspectVolumeDialog
				volume={{ id: "v1", name: anonymous, labels: {} } as never}
				serverName="TakeFlow PROD"
				onClose={vi.fn()}
			/>
		</QueryClientProvider>,
	);
}

describe("InspectVolumeDialog", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("shows the raw docker data and copies it", async () => {
		const user = userEvent.setup();
		const writeText = vi.spyOn(navigator.clipboard, "writeText");
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({
				ok: true,
				json: async () => ({ success: true, name: anonymous, driver: "local", labels: {} }),
			}),
		);
		renderDialog();

		expect(screen.getByText("4f1c9e2a7b3d · anonymous · TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("docker volume inspect")).toBeInTheDocument();
		expect(await screen.findByText(/"Driver": "local"/)).toBeInTheDocument();
		expect(screen.queryByText(/"success"/)).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Copy JSON" }));

		expect(writeText).toHaveBeenCalledWith(
			JSON.stringify({ Driver: "local", Labels: {}, Name: anonymous }, null, 2),
		);
	});

	it("explains why the data could not be read", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({ ok: false, json: async () => ({ error: "server is offline" }) }),
		);
		renderDialog();

		expect(await screen.findByRole("alert")).toHaveTextContent("server is offline");
	});
});
