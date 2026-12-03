import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { CreateContainerWizard } from "../create-container-wizard";

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		if (name === "servers") throw new Error("servers must come from the route");
		return { data: { items: [], totalItems: 0 }, isLoading: false };
	},
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [
			{ id: "srv1", name: "TakeFlow PROD", status: "online" },
			{ id: "srv2", name: "TakeFlow DEV", status: "online" },
		],
		isLoading: false,
	}),
}));

vi.mock("@/hooks/use-create-container", () => ({
	useCreateContainer: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe("CreateContainerWizard", () => {
	it("preselects the server of the query param", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter initialEntries={["/containers/create?server=srv1"]}>
				<CreateContainerWizard />
			</MemoryRouter>,
		);

		await user.type(
			screen.getByPlaceholderText("e.g. nginx:latest, postgres:16-alpine"),
			"nginx:alpine",
		);
		await user.click(screen.getByRole("button", { name: /Next/ }));

		expect(await screen.findByText("TakeFlow PROD")).toBeInTheDocument();
	});

	it("offers the servers of the route ordered by name", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter initialEntries={["/containers/create"]}>
				<CreateContainerWizard />
			</MemoryRouter>,
		);

		await user.type(
			screen.getByPlaceholderText("e.g. nginx:latest, postgres:16-alpine"),
			"nginx:alpine",
		);
		await user.click(screen.getByRole("button", { name: /Next/ }));
		const [serverSelect] = await screen.findAllByRole("combobox");
		await user.click(serverSelect);
		const options = await screen.findAllByRole("option");

		expect(options.map((option) => option.textContent)).toEqual([
			"TakeFlow DEVonline",
			"TakeFlow PRODonline",
		]);
	});
});
