import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useHasCapability } from "@/hooks/use-permissions";
import { FleetTabs } from "../fleet-tabs";

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: vi.fn(() => true),
}));

const counts = {
	servers: 5,
	containers: 428,
	apps: 90,
	images: 214,
	healthChecks: 12,
	backups: 6,
};

function renderTabs(overrides: Partial<typeof counts> = {}) {
	render(
		<MemoryRouter>
			<FleetTabs active="servers" counts={{ ...counts, ...overrides }} />
		</MemoryRouter>,
	);
}

function linkFor(label: string): HTMLElement {
	const link = screen.getByText(label).closest("a");
	if (!link) throw new Error(`no link for ${label}`);
	return link;
}

describe("FleetTabs", () => {
	beforeEach(() => {
		vi.mocked(useHasCapability).mockReturnValue(true);
	});

	it("renders the six tabs with counts and hrefs", () => {
		renderTabs();

		expect(screen.getAllByRole("link")).toHaveLength(6);
		expect(linkFor("Servers")).toHaveAttribute("href", "/servers");
		expect(linkFor("Containers")).toHaveAttribute("href", "/containers");
		expect(linkFor("Apps")).toHaveAttribute("href", "/apps");
		expect(linkFor("Images")).toHaveAttribute("href", "/images");
		expect(linkFor("Health checks")).toHaveAttribute("href", "/health-checks");
		expect(linkFor("Backups")).toHaveAttribute("href", "/backups");

		expect(screen.getByText("428")).toBeInTheDocument();
		expect(screen.getByText("214")).toBeInTheDocument();
		expect(screen.getByText("12")).toBeInTheDocument();
	});

	it("marks the active tab", () => {
		renderTabs();

		expect(linkFor("Servers")).toHaveAttribute("aria-current", "page");
		expect(linkFor("Containers")).not.toHaveAttribute("aria-current");
	});

	it("hides a tab without the capability", () => {
		vi.mocked(useHasCapability).mockImplementation((capability) => capability !== "backups.view");
		renderTabs();

		expect(screen.queryByText("Backups")).not.toBeInTheDocument();
		expect(screen.getAllByRole("link")).toHaveLength(5);
	});

	it("hides a count that has not loaded", () => {
		renderTabs({ apps: undefined });
		expect(screen.getByText("Apps")).toBeInTheDocument();
		expect(screen.queryByText("90")).not.toBeInTheDocument();
	});
});
