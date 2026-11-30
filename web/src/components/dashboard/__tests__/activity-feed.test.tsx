import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { EventRecord } from "@/hooks/use-events";
import { ActivityFeed } from "../activity-feed";

const event = {
	id: "e1",
	event_type: "container.started",
	severity: "info",
	server_name: "alpha",
	container_name: "web",
	timestamp: new Date(Date.now() - 5 * 60_000).toISOString(),
} as EventRecord;

function renderFeed(overrides: Partial<React.ComponentProps<typeof ActivityFeed>> = {}) {
	const props = {
		events: [event],
		pending: false,
		error: false,
		canViewEvents: true,
		onRetry: vi.fn(),
		...overrides,
	};
	render(
		<MemoryRouter>
			<ActivityFeed {...props} />
		</MemoryRouter>,
	);
	return props;
}

describe("ActivityFeed", () => {
	it("renders the event label, target and relative time", () => {
		renderFeed();

		expect(screen.getByText("Container Started")).toBeInTheDocument();
		expect(screen.getByText("alpha / web · 5m ago")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/events");
	});

	it("shows the empty state", () => {
		renderFeed({ events: [] });
		expect(screen.getByText("No events yet")).toBeInTheDocument();
		expect(document.querySelector(".lucide-activity")).not.toBeNull();
	});

	it("shows the loading state", () => {
		renderFeed({ pending: true });
		expect(screen.getByRole("status")).toBeInTheDocument();
	});

	it("shows the error state with retry", async () => {
		const user = userEvent.setup();
		const props = renderFeed({ error: true });

		expect(screen.getByRole("alert")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(props.onRetry).toHaveBeenCalled();
	});

	it("hides View all without events.view", () => {
		renderFeed({ canViewEvents: false });
		expect(screen.queryByRole("link", { name: "View all" })).not.toBeInTheDocument();
	});
});
