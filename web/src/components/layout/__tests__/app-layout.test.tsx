import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppLayout from "../app-layout";

const mocks = vi.hoisted(() => ({
	servers: [] as { id: string }[],
	canViewServers: true,
	useServersCalls: [] as (boolean | undefined)[],
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => (cap === "servers.view" ? mocks.canViewServers : true),
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: (enabled?: boolean) => {
		mocks.useServersCalls.push(enabled);
		return { data: enabled === false ? undefined : mocks.servers };
	},
}));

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
vi.mock("../resource-jobs-host", () => ({
	ResourceJobsHost: () => <div data-testid="resource-jobs" />,
}));

function ServerRoute() {
	const { id } = useParams();
	return <span data-testid="server">{id}</span>;
}

function renderLayout() {
	return render(
		<MemoryRouter initialEntries={["/"]}>
			<Routes>
				<Route element={<AppLayout />}>
					<Route index element={<input data-testid="input" />} />
					<Route path="servers/:id" element={<ServerRoute />} />
				</Route>
			</Routes>
		</MemoryRouter>,
	);
}

describe("app layout", () => {
	beforeEach(() => {
		localStorage.clear();
		mocks.servers = [];
		mocks.canViewServers = true;
		mocks.useServersCalls = [];
	});

	it("keeps background pulls and cleanups mounted on every page", () => {
		renderLayout();

		expect(screen.getByTestId("resource-jobs")).toBeInTheDocument();
	});

	it("leaves the main area focusable for dialogs that lose their opener", () => {
		renderLayout();
		const main = screen.getByRole("main");

		main.focus();

		expect(main).toHaveAttribute("tabindex", "-1");
		expect(main).toHaveFocus();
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

	it("opens the first servers with the number shortcut", () => {
		mocks.servers = [{ id: "srv1" }, { id: "srv2" }, { id: "srv3" }];
		renderLayout();

		fireEvent.keyDown(document, { key: "1" });
		expect(screen.getByTestId("server")).toHaveTextContent("srv1");

		fireEvent.keyDown(document, { key: "3" });
		expect(screen.getByTestId("server")).toHaveTextContent("srv3");
	});

	it("ignores the number shortcut while typing", () => {
		mocks.servers = [{ id: "srv1" }];
		renderLayout();
		const input = screen.getByTestId("input");
		input.focus();

		fireEvent.keyDown(input, { key: "1" });
		expect(screen.queryByTestId("server")).toBeNull();
	});

	it("ignores the number shortcut when the server does not exist", () => {
		mocks.servers = [{ id: "srv1" }];
		renderLayout();

		fireEvent.keyDown(document, { key: "3" });
		expect(screen.queryByTestId("server")).toBeNull();
	});

	it("skips querying servers without servers.view capability", () => {
		mocks.canViewServers = false;
		mocks.servers = [{ id: "srv1" }];
		renderLayout();

		expect(mocks.useServersCalls).toEqual([false]);
		fireEvent.keyDown(document, { key: "1" });
		expect(screen.queryByTestId("server")).toBeNull();
	});
});
