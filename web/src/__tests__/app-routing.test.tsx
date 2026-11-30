import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth-store";
import App from "@/App";

vi.mock("@/components/layout/app-layout", async () => {
	const { Outlet } = await vi.importActual<typeof import("react-router")>("react-router");
	return { default: () => <Outlet /> };
});

vi.mock("@/pages/networks", () => ({ default: () => <div>networks-page</div> }));
vi.mock("@/pages/volumes", () => ({ default: () => <div>volumes-page</div> }));

function setAdmin(capabilities: string[]) {
	useAuthStore.setState({
		isAuthenticated: true,
		isLoading: false,
		admin: {
			id: "u1",
			email: "user@example.com",
			created: "",
			updated: "",
			is_superuser: false,
			capabilities,
		},
	});
}

describe("read route guards", () => {
	beforeEach(() => setAdmin(["networks.view", "volumes.view"]));

	it("renders networks for a view-only admin", async () => {
		render(
			<MemoryRouter initialEntries={["/networks"]}>
				<App />
			</MemoryRouter>,
		);

		expect(await screen.findByText("networks-page")).toBeInTheDocument();
	});

	it("renders volumes for a view-only admin", async () => {
		render(
			<MemoryRouter initialEntries={["/volumes"]}>
				<App />
			</MemoryRouter>,
		);

		expect(await screen.findByText("volumes-page")).toBeInTheDocument();
	});

	it("keeps the pages for a manage-only admin", async () => {
		setAdmin(["networks.manage", "volumes.manage"]);

		render(
			<MemoryRouter initialEntries={["/networks"]}>
				<App />
			</MemoryRouter>,
		);

		expect(await screen.findByText("networks-page")).toBeInTheDocument();
	});
});
