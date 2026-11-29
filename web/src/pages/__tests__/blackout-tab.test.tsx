import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const { windows } = vi.hoisted(() => ({
	windows: [
		{
			id: "bw-1",
			name: "Weekly",
			server_ids: ["srv-1", "srv-2"],
			start_time: "2026-11-28T02:00:00Z",
			end_time: "2026-11-28T04:00:00Z",
		},
		{
			id: "bw-2",
			name: "All servers",
			server_ids: [],
			start_time: "2026-12-01T02:00:00Z",
			end_time: "2026-12-01T04:00:00Z",
		},
		{
			id: "bw-3",
			name: "Legacy",
			server_ids: null,
			start_time: "2026-12-02T02:00:00Z",
			end_time: "2026-12-02T04:00:00Z",
		},
	],
}));

vi.mock("@/hooks/use-settings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/hooks/use-settings")>();
	const mutation = () => ({ mutate: vi.fn(), isPending: false });
	return {
		...actual,
		useBlackoutWindows: () => ({ data: windows, isLoading: false }),
		useCreateBlackoutWindow: mutation,
		useUpdateBlackoutWindow: mutation,
		useDeleteBlackoutWindow: mutation,
	};
});

import { BlackoutTab } from "../settings";

describe("BlackoutTab", () => {
	it("shows the window servers and fills the edit form from server_ids", async () => {
		const user = userEvent.setup();
		render(<BlackoutTab />);

		expect(screen.getByText("srv-1, srv-2")).toBeInTheDocument();
		expect(screen.getAllByText("all")).toHaveLength(2);

		const row = screen.getByText("Weekly").closest("tr");
		expect(row).not.toBeNull();
		await user.click(within(row as HTMLElement).getAllByRole("button")[0]);

		expect(screen.getByLabelText("Server ID (empty = all)")).toHaveValue("srv-1");
		expect(screen.getByRole("button", { name: "Save Changes" })).toBeInTheDocument();
	});
});
