import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { CreateContainerWizard } from "../create-container-wizard";

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (_name: string, options?: { filter?: string }) => ({
		data: {
			items: options?.filter?.includes("server =")
				? []
				: [
						{ id: "srv1", name: "TakeFlow PROD", status: "online" },
						{ id: "srv2", name: "TakeFlow DEV", status: "online" },
					],
			totalItems: 2,
		},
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
});
