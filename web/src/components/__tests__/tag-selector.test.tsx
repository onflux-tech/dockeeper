import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	applyTag: vi.fn(),
	removeTag: vi.fn(),
	tagNames: [
		{ name: "db", color: "#3b82f6", count: 1 },
		{ name: "db2", color: "#22c55e", count: 2 },
	],
}));

vi.mock("@/hooks/use-tags", () => ({
	useTagNames: () => ({ data: { items: mocks.tagNames } }),
	useTags: () => ({
		data: {
			items: [
				{
					id: "tag1",
					name: "db",
					color: "#3b82f6",
					resource_type: "server",
					resource_id: "srv1",
					created: "",
				},
			],
		},
	}),
	useApplyTag: () => ({ mutate: mocks.applyTag }),
	useRemoveTag: () => ({ mutate: mocks.removeTag }),
}));

import { TagSelector } from "../tag-selector";

describe("TagSelector", () => {
	it("shows an applied tag instead of no tags found", async () => {
		mocks.tagNames = [{ name: "db", color: "#3b82f6", count: 1 }];
		const user = userEvent.setup();
		render(<TagSelector resourceType="server" resourceId="srv1" />);

		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.type(screen.getByPlaceholderText("Search or create tag..."), "DB");

		expect(screen.getByText("Already applied.")).toBeInTheDocument();
		expect(screen.queryByText("No tags found.")).not.toBeInTheDocument();
		expect(screen.queryByText(/Create "DB"/)).not.toBeInTheDocument();
	});

	it("lists other suggestions below the applied notice", async () => {
		mocks.tagNames = [
			{ name: "db", color: "#3b82f6", count: 1 },
			{ name: "db2", color: "#22c55e", count: 2 },
		];
		const user = userEvent.setup();
		render(<TagSelector resourceType="server" resourceId="srv1" />);

		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.type(screen.getByPlaceholderText("Search or create tag..."), "db");

		const notice = screen.getByText("Already applied.");
		const suggestion = screen.getByRole("button", { name: /db2/ });
		expect(
			notice.compareDocumentPosition(suggestion) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("still offers create for a new tag", async () => {
		mocks.tagNames = [{ name: "db", color: "#3b82f6", count: 1 }];
		const user = userEvent.setup();
		render(<TagSelector resourceType="server" resourceId="srv1" />);

		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.type(screen.getByPlaceholderText("Search or create tag..."), "cache");

		expect(screen.getByText(/Create "cache"/)).toBeInTheDocument();
		expect(screen.queryByText("Already applied.")).not.toBeInTheDocument();
	});
});
