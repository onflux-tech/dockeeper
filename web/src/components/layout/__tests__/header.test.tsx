import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { SidebarContext } from "../sidebar-context";
import { Header } from "../header";

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [{ id: "s1", name: "TakeFlow PROD", hostname: "takeflow" }],
	}),
}));

function renderHeader(path: string) {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<SidebarContext.Provider
				value={{
					collapsed: false,
					setCollapsed: vi.fn(),
					mobileOpen: false,
					setMobileOpen: vi.fn(),
				}}
			>
				<Header />
			</SidebarContext.Provider>
		</MemoryRouter>,
	);
}

describe("header", () => {
	it("renders the fleet overview breadcrumb, search and docs", () => {
		renderHeader("/");

		expect(screen.getByText("Fleet")).toBeInTheDocument();
		expect(screen.getByText("Overview")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /search or run a command/i })).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/docs");
	});

	it("renders the section breadcrumbs from the frames", () => {
		renderHeader("/alerts");
		expect(screen.getByText("Alerts")).toBeInTheDocument();

		renderHeader("/events");
		expect(screen.getAllByText("Activity").length).toBeGreaterThan(0);
	});

	it("shows the settings level without a tab", () => {
		renderHeader("/settings");
		expect(screen.getByText("Manager")).toBeInTheDocument();
		expect(screen.getByText("Settings")).toBeInTheDocument();
	});

	it("adds the settings tab as a third level", () => {
		renderHeader("/settings?tab=retention");
		expect(screen.getByText("Manager")).toBeInTheDocument();
		expect(screen.getByText("Settings")).toBeInTheDocument();
		expect(screen.getByText("Retention")).toBeInTheDocument();
	});

	it("treats the server create page as the fleet list", () => {
		renderHeader("/servers/create");
		expect(screen.getByText("Fleet")).toBeInTheDocument();
		expect(screen.getByText("Servers")).toBeInTheDocument();
	});

	it("falls back to the fleet label for untouched pages", () => {
		renderHeader("/containers");
		expect(screen.getByText("Fleet")).toBeInTheDocument();
		expect(screen.getByText("Containers")).toBeInTheDocument();
	});

	it("shows the server name and the resource", () => {
		renderHeader("/servers/s1");
		expect(screen.getByText("Servers")).toBeInTheDocument();
		expect(screen.getByText("TakeFlow PROD")).toBeInTheDocument();

		renderHeader("/servers/s1/networks");
		expect(screen.getAllByText("TakeFlow PROD").length).toBeGreaterThan(0);
		expect(screen.getByText("Network & proxy")).toBeInTheDocument();
	});

	it("opens the command palette from the search button", () => {
		const listener = vi.fn();
		document.addEventListener("keydown", listener);
		renderHeader("/");

		fireEvent.click(screen.getByRole("button", { name: /search or run a command/i }));

		expect(listener).toHaveBeenCalled();
		const event = listener.mock.calls[0][0] as KeyboardEvent;
		expect(event.key).toBe("k");
		expect(event.metaKey).toBe(true);
		document.removeEventListener("keydown", listener);
	});

	it("gives the search the same side columns so it stays centered", () => {
		const { container } = renderHeader("/");

		const header = container.querySelector("header");
		expect(header).toHaveClass("grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]");

		const columns = [...(header?.children ?? [])];
		expect(columns).toHaveLength(3);
		expect(columns[0]).toHaveClass("min-w-0", "overflow-hidden");
		expect(columns[1]).toContainElement(
			screen.getByRole("button", { name: /search or run a command/i }),
		);
	});

	it("truncates long settings breadcrumbs inside the constrained left column", () => {
		const { container } = renderHeader("/settings?tab=agents");

		const breadcrumb = container.querySelector('nav[aria-label="breadcrumb"]');
		const list = container.querySelector('ol[data-slot="breadcrumb-list"]');
		expect(breadcrumb).toHaveClass("min-w-0", "overflow-hidden");
		expect(list).toHaveClass("min-w-0", "overflow-hidden");
		expect(screen.getByText("Agent versions")).toHaveClass("truncate");
	});

	it("keeps the mobile menu and the breadcrumb in the same cell", () => {
		const { container } = renderHeader("/");

		const header = container.querySelector("header");
		const left = header?.children[0];

		expect(left).toHaveClass("min-w-0");
		expect(left).toContainElement(screen.getByText("Fleet"));
		expect(left?.querySelector("button")).not.toBeNull();
	});
});
