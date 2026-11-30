import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { OverviewPanel } from "../overview-panel";

describe("OverviewPanel", () => {
	it("renders the title, count, link and children", () => {
		render(
			<MemoryRouter>
				<OverviewPanel title="Needs attention" count={3} linkLabel="All alerts" linkHref="/alerts">
					<p>panel body</p>
				</OverviewPanel>
			</MemoryRouter>,
		);

		expect(screen.getByRole("heading", { name: "Needs attention" })).toBeInTheDocument();
		expect(screen.getByText("3")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "All alerts" })).toHaveAttribute("href", "/alerts");
		expect(screen.getByText("panel body")).toBeInTheDocument();
	});
});
