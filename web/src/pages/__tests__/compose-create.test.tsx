import { render, screen, waitFor, fireEvent } from "@testing-library/react";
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

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [
			{ id: "s1", hostname: "takeflow", status: "online" },
			{ id: "s2", hostname: "offline", status: "offline" },
		],
	}),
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
		validateMut.mutateAsync.mockReset();
		validateMut.mutateAsync.mockResolvedValue({ valid: true, errors: [] });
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

	it("loads .yml file upload and rejects files over 100 KB", async () => {
		renderCreate("/compose/create?server=s1");

		const input = screen.getByLabelText("Upload YAML file") as HTMLInputElement;
		const smallFile = new File(["services:\n  api:\n    image: nginx:alpine\n"], "compose.yml", {
			type: "text/yaml",
		});
		fireEvent.change(input, { target: { files: [smallFile] } });

		await waitFor(() =>
			expect((screen.getByLabelText("Compose YAML") as HTMLTextAreaElement).value).toContain(
				"nginx:alpine",
			),
		);

		const bigContent = "a".repeat(100 * 1024 + 1);
		const bigFile = new File([bigContent], "huge.yml", { type: "text/yaml" });
		fireEvent.change(input, { target: { files: [bigFile] } });

		expect(await screen.findByText(/100 KB/i)).toBeInTheDocument();
	});

	it("renders 4-item validation checklist and handles null errors payload", async () => {
		validateMut.mutateAsync.mockResolvedValueOnce({ valid: true, errors: null });
		const user = userEvent.setup();
		renderCreate("/compose/create?server=s1");

		await user.type(screen.getByLabelText("Stack Name"), "billing");
		await user.type(
			screen.getByLabelText("Compose YAML"),
			"services:\n  web:\n    image: nginx:alpine",
		);
		await user.click(screen.getByRole("button", { name: /validate/i }));

		await waitFor(() => expect(screen.getByText("YAML syntax")).toBeInTheDocument());
		expect(screen.getByText("Top-level keys")).toBeInTheDocument();
		expect(screen.getByText("Image or build per service")).toBeInTheDocument();
		expect(screen.getByText("Volume mounts")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
	});
});
