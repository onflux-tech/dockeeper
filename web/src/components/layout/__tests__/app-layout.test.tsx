import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppLayout from "../app-layout";

vi.mock("../sidebar", async () => {
	const { useSidebar } = await import("../sidebar-context");
	return {
		DesktopSidebar: () => {
			const { collapsed } = useSidebar();
			return <div>{`collapsed:${String(collapsed)}`}</div>;
		},
		MobileSidebar: () => null,
	};
});

vi.mock("../header", () => ({ Header: () => null }));
vi.mock("../command-menu", () => ({ CommandMenu: () => null }));

function renderLayout() {
	return render(
		<MemoryRouter initialEntries={["/"]}>
			<Routes>
				<Route element={<AppLayout />}>
					<Route index element={<input data-testid="input" />} />
				</Route>
			</Routes>
		</MemoryRouter>,
	);
}

describe("app layout", () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it("toggles the sidebar with the bracket shortcut", () => {
		renderLayout();
		expect(screen.getByText("collapsed:false")).toBeInTheDocument();

		fireEvent.keyDown(document, { key: "[" });
		expect(screen.getByText("collapsed:true")).toBeInTheDocument();

		fireEvent.keyDown(document, { key: "[" });
		expect(screen.getByText("collapsed:false")).toBeInTheDocument();
	});

	it("ignores the shortcut while typing", () => {
		renderLayout();
		const input = screen.getByTestId("input");
		input.focus();

		fireEvent.keyDown(input, { key: "[" });
		expect(screen.getByText("collapsed:false")).toBeInTheDocument();
	});
});
