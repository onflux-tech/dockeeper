import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { FirstRun } from "../first-run";

function renderFirstRun(overrides: Partial<React.ComponentProps<typeof FirstRun>> = {}) {
	render(
		<MemoryRouter>
			<FirstRun checklist={<div>checklist node</div>} canManageServers {...overrides} />
		</MemoryRouter>,
	);
}

describe("FirstRun", () => {
	it("renders the hero, steps, facts and actions", () => {
		renderFirstRun();

		expect(screen.getByText("Connect your first server")).toBeInTheDocument();
		expect(screen.getByText(/Dockeeper watches each server/)).toBeInTheDocument();
		expect(screen.getByText("Name it")).toBeInTheDocument();
		expect(screen.getByText("Run one command")).toBeInTheDocument();
		expect(screen.getByText("Watch it connect")).toBeInTheDocument();
		expect(screen.getByText("Outbound only, agent to manager")).toBeInTheDocument();
		expect(screen.getByText("Docker optional: host-only mode without it")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Add server" })).toHaveAttribute(
			"href",
			"/servers/create",
		);
		expect(screen.getByRole("link", { name: "Quick install" })).toHaveAttribute(
			"href",
			"/servers/create?mode=quick",
		);
		expect(screen.getByText("checklist node")).toBeInTheDocument();
	});

	it("renders the preview cards", () => {
		renderFirstRun();

		expect(screen.getByText("WHAT SHOWS UP HERE")).toBeInTheDocument();
		expect(screen.getByText("Needs attention")).toBeInTheDocument();
		expect(screen.getByText("Servers")).toBeInTheDocument();
		expect(screen.getByText("Activity")).toBeInTheDocument();
	});

	it("hides the hero actions without servers.manage", () => {
		renderFirstRun({ canManageServers: false });

		expect(screen.queryByRole("link", { name: "Add server" })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: "Quick install" })).not.toBeInTheDocument();
	});
});
