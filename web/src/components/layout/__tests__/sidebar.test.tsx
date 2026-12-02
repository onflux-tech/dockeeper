import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAlertRules } from "@/hooks/use-alerts";
import { useServers } from "@/hooks/use-servers";
import { useAuthStore } from "@/stores/auth-store";
import { SidebarContext } from "../sidebar-context";
import { DesktopSidebar, MobileSidebar } from "../sidebar";

vi.mock("@/hooks/use-servers", () => ({
	useServers: vi.fn(() => ({
		data: Array.from({ length: 5 }, (_, index) => ({ id: `s${index}`, name: `Server ${index}` })),
	})),
}));

vi.mock("@/hooks/use-alerts", () => ({
	useAlertRules: vi.fn(() => ({
		data: [
			{ id: "a1", state: "firing" },
			{ id: "a2", state: "firing" },
			{ id: "a3", state: "firing" },
			{ id: "a4", state: "ok" },
		],
	})),
}));

function setAdmin(capabilities: string[], isSuperuser = false, groups?: string[]) {
	useAuthStore.setState({
		isAuthenticated: true,
		isLoading: false,
		admin: {
			id: "u1",
			email: "joseph@example.com",
			created: "",
			updated: "",
			is_superuser: isSuperuser,
			capabilities,
			groups,
		},
	});
}

function renderSidebar(collapsed: boolean) {
	return render(
		<TooltipProvider>
			<MemoryRouter initialEntries={["/"]}>
				<SidebarContext.Provider
					value={{
						collapsed,
						setCollapsed: vi.fn(),
						mobileOpen: false,
						setMobileOpen: vi.fn(),
					}}
				>
					<DesktopSidebar />
				</SidebarContext.Provider>
			</MemoryRouter>
		</TooltipProvider>,
	);
}

function renderMobile(collapsed: boolean) {
	return render(
		<TooltipProvider>
			<MemoryRouter initialEntries={["/"]}>
				<SidebarContext.Provider
					value={{
						collapsed,
						setCollapsed: vi.fn(),
						mobileOpen: true,
						setMobileOpen: vi.fn(),
					}}
				>
					<MobileSidebar />
				</SidebarContext.Provider>
			</MemoryRouter>
		</TooltipProvider>,
	);
}

describe("sidebar", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		setAdmin(["servers.view", "alerts.view", "events.view", "settings.view"], true);
	});

	it("shows the five shell items with their counters", () => {
		renderSidebar(false);

		expect(screen.getByText("Overview")).toBeInTheDocument();
		expect(screen.getByText("Servers")).toBeInTheDocument();
		expect(screen.getByText("Alerts")).toBeInTheDocument();
		expect(screen.getByText("Activity")).toBeInTheDocument();
		expect(screen.getByText("Settings")).toBeInTheDocument();
		expect(screen.getByText("5")).toBeInTheDocument();
		expect(screen.getByText("3")).toBeInTheDocument();
		expect(vi.mocked(useServers)).toHaveBeenCalledWith(true);
		expect(vi.mocked(useAlertRules)).toHaveBeenCalledWith(undefined, true);
	});

	it("caps the counters", () => {
		vi.mocked(useServers).mockReturnValueOnce({
			data: Array.from({ length: 500 }, (_, index) => ({ id: `s${index}` })),
		} as unknown as ReturnType<typeof useServers>);
		vi.mocked(useAlertRules).mockReturnValueOnce({
			data: Array.from({ length: 200 }, () => ({ state: "firing" })),
		} as unknown as ReturnType<typeof useAlertRules>);

		renderSidebar(false);

		expect(screen.getByText("500+")).toBeInTheDocument();
		expect(screen.getByText("200+")).toBeInTheDocument();
	});

	it("does not load servers without the capability", () => {
		setAdmin(["alerts.view", "events.view", "settings.view"]);
		renderSidebar(false);

		expect(screen.queryByText("Servers")).not.toBeInTheDocument();
		expect(vi.mocked(useServers)).toHaveBeenCalledWith(false);
	});

	it("marks the active route", () => {
		renderSidebar(false);
		expect(screen.getByRole("link", { name: "Overview" })).toHaveClass("bg-secondary");
	});

	it("hides the labels when collapsed", () => {
		renderSidebar(true);
		expect(screen.queryByText("Overview")).not.toBeInTheDocument();
		expect(screen.queryByText("Servers")).not.toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Overview" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
	});

	it("labels the user with the first group", () => {
		setAdmin(["servers.view"], false, ["Operators", "Viewers"]);
		renderSidebar(false);
		expect(screen.getByText("Operators")).toBeInTheDocument();
		expect(screen.queryByText("Member")).not.toBeInTheDocument();
	});

	it("prefers the group over the superuser label", () => {
		setAdmin(["servers.view"], true, ["Administrators"]);
		renderSidebar(false);
		expect(screen.getByText("Administrators")).toBeInTheDocument();
		expect(screen.queryByText("Administrator")).not.toBeInTheDocument();
	});

	it("falls back to Administrator for a superuser without a group", () => {
		setAdmin(["servers.view"], true, []);
		renderSidebar(false);
		expect(screen.getByText("Administrator")).toBeInTheDocument();
	});

	it("falls back to Member for a user without a group or with a stored session that has none", () => {
		setAdmin(["servers.view"], false);
		renderSidebar(false);
		expect(screen.getByText("Member")).toBeInTheDocument();
	});

	it("truncates a long group name", () => {
		setAdmin(["servers.view"], false, ["A very long group name that does not fit the sidebar"]);
		renderSidebar(false);
		const label = screen.getByText("A very long group name that does not fit the sidebar");
		expect(label.className).toContain("truncate");
	});

	it("labels the collapse button", () => {
		renderSidebar(false);
		expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
	});

	it("hides alerts without the capability", () => {
		setAdmin(["servers.view", "events.view", "settings.view"]);
		renderSidebar(false);

		expect(screen.queryByText("Alerts")).not.toBeInTheDocument();
		expect(vi.mocked(useAlertRules)).toHaveBeenCalledWith(undefined, false);
	});

	it("keeps the labels in the mobile sheet even when collapsed", () => {
		renderMobile(true);
		expect(screen.getByText("Overview")).toBeInTheDocument();
		expect(screen.getByText("Settings")).toBeInTheDocument();
	});

	it("describes the mobile sheet", () => {
		renderMobile(true);
		expect(screen.getByRole("dialog", { name: "dockeeper" })).toHaveAccessibleDescription(
			"Main navigation",
		);
	});

	it("closes the mobile sheet from the profile item", async () => {
		const setMobileOpen = vi.fn();
		const user = userEvent.setup();
		render(
			<TooltipProvider>
				<MemoryRouter initialEntries={["/"]}>
					<SidebarContext.Provider
						value={{
							collapsed: false,
							setCollapsed: vi.fn(),
							mobileOpen: true,
							setMobileOpen,
						}}
					>
						<MobileSidebar />
					</SidebarContext.Provider>
				</MemoryRouter>
			</TooltipProvider>,
		);

		await user.click(screen.getByRole("button", { name: /joseph@example.com/ }));
		await user.click(screen.getByRole("menuitem", { name: "Profile" }));

		expect(setMobileOpen).toHaveBeenCalledWith(false);
	});
});
