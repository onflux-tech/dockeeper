import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { OverviewHeader } from "../overview-header";

function renderHeader(overrides: Partial<React.ComponentProps<typeof OverviewHeader>> = {}) {
	const onRangeChange = vi.fn();
	render(
		<MemoryRouter>
			<OverviewHeader
				title="Overview"
				subtitle="All clear"
				range="24h"
				onRangeChange={onRangeChange}
				canManageServers
				firstRun={false}
				{...overrides}
			/>
		</MemoryRouter>,
	);
	return onRangeChange;
}

describe("OverviewHeader", () => {
	it("renders the title, subtitle and Add server link", () => {
		renderHeader();

		expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
		expect(screen.getByText("All clear")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Add server/ })).toHaveAttribute(
			"href",
			"/servers/create",
		);
	});

	it("changes the range", async () => {
		const user = userEvent.setup();
		const onRangeChange = renderHeader();

		await user.click(screen.getByRole("button", { name: /Last 24 hours/ }));
		await user.click(screen.getByRole("menuitem", { name: "7 days" }));

		expect(onRangeChange).toHaveBeenCalledWith("7d");
	});

	it("hides the actions on the first run", () => {
		renderHeader({ firstRun: true });

		expect(screen.queryByRole("button", { name: /Last/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: /Add server/ })).not.toBeInTheDocument();
	});

	it("hides Add server without servers.manage", () => {
		renderHeader({ canManageServers: false });

		expect(screen.queryByRole("link", { name: /Add server/ })).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: /Last 24 hours/ })).toBeInTheDocument();
	});
});
