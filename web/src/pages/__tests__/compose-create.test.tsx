import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ComposeCreatePage from "../compose-create";

const createMut = {
	mutateAsync: vi.fn().mockResolvedValue({ id: "stack1" }),
	isPending: false,
	isSuccess: false,
};

const validateMut = {
	mutateAsync: vi.fn().mockResolvedValue({ valid: true, errors: [] }),
	isPending: false,
};

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		if (name === "servers") {
			return {
				data: {
					items: [
						{ id: "s1", hostname: "takeflow", status: "online" },
						{ id: "s2", hostname: "offline", status: "offline" },
					],
				},
			};
		}
		return { data: { items: [] } };
	},
}));

vi.mock("@/hooks/use-compose", () => ({
	useCreateStack: () => createMut,
	useValidateCompose: () => validateMut,
	streamComposeOp: vi.fn(),
}));

function renderCreate(path: string) {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<Routes>
				<Route path="/compose/create" element={<ComposeCreatePage />} />
				<Route path="/servers/:id/compose" element={<div>server-compose</div>} />
				<Route path="/servers" element={<div>servers-page</div>} />
			</Routes>
		</MemoryRouter>,
	);
}

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
	await user.type(screen.getByLabelText("Stack Name"), "my-stack");
	await user.type(
		screen.getByLabelText("Compose YAML"),
		"services:\n  web:\n    image: nginx:alpine",
	);
	await user.click(screen.getByRole("button", { name: /validate/i }));
	await waitFor(() => expect(screen.getByRole("button", { name: /next/i })).toBeEnabled());
}

describe("compose create", () => {
	beforeEach(() => {
		createMut.isSuccess = false;
		createMut.mutateAsync.mockClear();
		validateMut.mutateAsync.mockClear();
	});

	it("starts with the server from the query", async () => {
		const user = userEvent.setup();
		renderCreate("/compose/create?server=s1");

		await fillForm(user);
		await user.click(screen.getByRole("button", { name: /next/i }));

		expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
		expect(screen.getAllByText("takeflow").length).toBeGreaterThan(0);
	});

	it("returns to the server compose page from the header link", async () => {
		const user = userEvent.setup();
		renderCreate("/compose/create?server=s1");

		await user.click(screen.getByRole("link", { name: "Back to stacks" }));

		expect(await screen.findByText("server-compose")).toBeInTheDocument();
	});

	it("returns to the server compose page from back", async () => {
		const user = userEvent.setup();
		renderCreate("/compose/create?server=s1");

		await user.click(screen.getByRole("button", { name: /back/i }));

		expect(await screen.findByText("server-compose")).toBeInTheDocument();
	});

	it("returns to the server compose page after creating", async () => {
		const user = userEvent.setup();
		renderCreate("/compose/create?server=s1");

		await fillForm(user);
		await user.click(screen.getByRole("button", { name: /next/i }));
		await user.click(screen.getByRole("button", { name: /create stack/i }));

		expect(await screen.findByText("server-compose")).toBeInTheDocument();
		expect(createMut.mutateAsync).toHaveBeenCalledWith(
			expect.objectContaining({ server_id: "s1" }),
		);
	});

	it("returns to the server compose page from done", async () => {
		createMut.isSuccess = true;
		const user = userEvent.setup();
		renderCreate("/compose/create?server=s1");

		await fillForm(user);
		await user.click(screen.getByRole("button", { name: /next/i }));
		await user.click(screen.getByRole("button", { name: "Done" }));

		expect(await screen.findByText("server-compose")).toBeInTheDocument();
	});

	it("falls back to the server list without a query server", async () => {
		const user = userEvent.setup();
		renderCreate("/compose/create");

		await user.click(screen.getByRole("button", { name: /back/i }));

		expect(await screen.findByText("servers-page")).toBeInTheDocument();
	});

	it("blocks an offline server", async () => {
		const user = userEvent.setup();
		renderCreate("/compose/create?server=s2");

		await user.type(screen.getByLabelText("Stack Name"), "my-stack");
		await user.type(
			screen.getByLabelText("Compose YAML"),
			"services:\n  web:\n    image: nginx:alpine",
		);
		await user.click(screen.getByRole("button", { name: /validate/i }));
		await waitFor(() => expect(validateMut.mutateAsync).toHaveBeenCalled());

		expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
	});
});
