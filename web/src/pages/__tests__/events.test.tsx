import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EventsPage from "../events";

const mocks = vi.hoisted(() => ({
	calls: [] as Record<string, unknown>[],
}));

vi.mock("@/hooks/use-events", () => ({
	useEvents: (params: Record<string, unknown>) => {
		mocks.calls.push(params);
		return { data: [], isLoading: false };
	},
}));

vi.mock("@/components/server-filter-select", () => ({
	ServerFilterSelect: () => null,
}));

describe("EventsPage", () => {
	beforeEach(() => {
		mocks.calls = [];
	});

	it("filters by the server of the query param", () => {
		render(
			<MemoryRouter initialEntries={["/events?server=srv1"]}>
				<EventsPage />
			</MemoryRouter>,
		);

		expect(mocks.calls[0]).toMatchObject({ server_id: "srv1" });
	});

	it("filters by the image and volume events", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter initialEntries={["/events"]}>
				<EventsPage />
			</MemoryRouter>,
		);
		const [type] = screen.getAllByRole("combobox");

		await user.click(type!);

		for (const name of [
			"Image Pulled",
			"Image Removed",
			"Images Pruned",
			"Image Prune Failed",
			"Volume Removed",
			"Volume Remove Failed",
		]) {
			expect(screen.getByRole("option", { name })).toBeInTheDocument();
		}
	});

	it("shows every server without the query param", () => {
		render(
			<MemoryRouter initialEntries={["/events"]}>
				<EventsPage />
			</MemoryRouter>,
		);

		expect(mocks.calls[0]).toMatchObject({ server_id: undefined });
	});
});
