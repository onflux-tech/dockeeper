import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		throw new Error(`${name} must come from a route`);
	},
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [
			{ id: "s3", name: "Zeta", hostname: "zeta" },
			{ id: "s2", name: "", hostname: "mid-host" },
			{ id: "s1", name: "Alpha", hostname: "alpha" },
		],
		isLoading: false,
	}),
}));

import { ServerFilterSelect } from "../server-filter-select";

describe("ServerFilterSelect", () => {
	it("lists the servers of the route ordered by name or hostname", async () => {
		const user = userEvent.setup();
		render(<ServerFilterSelect value="all" onValueChange={vi.fn()} />);

		await user.click(screen.getByRole("combobox"));
		const options = await screen.findAllByRole("option");

		expect(options.map((option) => option.textContent)).toEqual([
			"All Servers",
			"Alpha",
			"mid-host",
			"Zeta",
		]);
	});
});
