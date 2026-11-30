import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAlertRules } from "@/hooks/use-alerts";
import { useAuthStore } from "@/stores/auth-store";
import { SidebarContext } from "../sidebar-context";
import { DesktopSidebar, MobileSidebar } from "../sidebar";

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: Array.from({ length: 5 }, (_, index) => ({ id: `s${index}`, name: `Server ${index}` })),
	}),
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

function setAdmin(capabilities: string[], isSuperuser = false) {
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
	beforeEach(() =>
		setAdmin(["servers.view", "alerts.view", "events.view", "settings.view"], true),
	);

	it("shows the five shell items with their counters", () => {
		renderSidebar(false);

		expect(screen.getByText("Overview")).toBeInTheDocument();
		expect(screen.getByText("Servers")).toBeInTheDocument();
		expect(screen.getByText("Alerts")).toBeInTheDocument();
		expect(screen.getByText("Activity")).toBeInTheDocument();
		expect(screen.getByText("Settings")).toBeInTheDocument();
		expect(screen.getByText("5")).toBeInTheDocument();
		expect(screen.getByText("3")).toBeInTheDocument();
	});

	it("marks the active route", () => {
		renderSidebar(false);
		expect(screen.getByRole("link", { name: "Overview" })).toHaveClass("bg-secondary");
	});

	it("hides the labels when collapsed", () => {
		renderSidebar(true);
		expect(screen.queryByText("Overview")).not.toBeInTheDocument();
		expect(screen.queryByText("Servers")).not.toBeInTheDocument();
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
});
