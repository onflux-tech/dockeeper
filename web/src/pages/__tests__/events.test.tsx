import { render } from "@testing-library/react";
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

	it("shows every server without the query param", () => {
		render(
			<MemoryRouter initialEntries={["/events"]}>
				<EventsPage />
			</MemoryRouter>,
		);

		expect(mocks.calls[0]).toMatchObject({ server_id: undefined });
	});
});
