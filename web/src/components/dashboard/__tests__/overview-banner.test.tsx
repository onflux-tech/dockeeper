import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { OverviewBanner } from "../overview-banner";

describe("OverviewBanner", () => {
	it("shows the stale time and retries", async () => {
		const user = userEvent.setup();
		const onRetry = vi.fn();
		render(
			<OverviewBanner
				staleAt={new Date(2026, 10, 30, 14, 1).getTime()}
				onRetry={onRetry}
				retrying={false}
			/>,
		);

		expect(screen.getByText(/Couldn't refresh · showing data from 14:01/)).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(onRetry).toHaveBeenCalled();
	});

	it("renders nothing without a stale time", () => {
		const { container } = render(
			<OverviewBanner staleAt={null} onRetry={vi.fn()} retrying={false} />,
		);

		expect(container).toBeEmptyDOMElement();
	});
});
