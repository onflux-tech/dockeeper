import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

const mocks = vi.hoisted(() => ({
	applyTag: vi.fn(),
	removeTag: vi.fn(),
	canManageTags: true,
	toastSuccess: vi.fn(),
	tagNames: [
		{ name: "db", color: "#3b82f6", count: 1 },
		{ name: "db2", color: "#22c55e", count: 2 },
	],
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => mocks.canManageTags,
}));

vi.mock("sonner", () => ({
	toast: {
		success: (...args: unknown[]) => mocks.toastSuccess(...args),
		error: vi.fn(),
	},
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
	useRemoveTag: () => ({
		mutate: (id: string, opts?: { onSuccess?: () => void }) => {
			mocks.removeTag(id);
			opts?.onSuccess?.();
		},
	}),
}));

import { TagSelector } from "../tag-selector";

function renderSelector(props: React.ComponentProps<typeof TagSelector>) {
	return render(
		<TooltipProvider>
			<TagSelector {...props} />
		</TooltipProvider>,
	);
}

describe("TagSelector", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.canManageTags = true;
	});

	it("shows an applied tag instead of no tags found", async () => {
		mocks.tagNames = [{ name: "db", color: "#3b82f6", count: 1 }];
		const user = userEvent.setup();
		renderSelector({ resourceType: "server", resourceId: "srv1" });

		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.type(screen.getByPlaceholderText("Search or create tag..."), "DB");

		expect(screen.getByText("Already applied.")).toBeInTheDocument();
		expect(screen.queryByText("No tags found.")).not.toBeInTheDocument();
		expect(screen.queryByText(/Create "DB"/)).not.toBeInTheDocument();
	});

	it("shows resourceName in already-applied notice when provided", async () => {
		const user = userEvent.setup();
		renderSelector({
			resourceType: "server",
			resourceId: "srv1",
			resourceName: "postgres-main",
		});

		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.type(screen.getByPlaceholderText("Search or create tag..."), "db");

		expect(screen.getByText("db is already on postgres-main")).toBeInTheDocument();
	});

	it("lists other suggestions below the applied notice", async () => {
		mocks.tagNames = [
			{ name: "db", color: "#3b82f6", count: 1 },
			{ name: "db2", color: "#22c55e", count: 2 },
		];
		const user = userEvent.setup();
		renderSelector({ resourceType: "server", resourceId: "srv1" });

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
		renderSelector({ resourceType: "server", resourceId: "srv1" });

		await user.click(screen.getByRole("button", { name: "Tag" }));
		await user.type(screen.getByPlaceholderText("Search or create tag..."), "cache");

		expect(screen.getByText(/Create "cache"/)).toBeInTheDocument();
		expect(screen.queryByText("Already applied.")).not.toBeInTheDocument();
	});

	it("removes tag with a single Undo toast", async () => {
		const user = userEvent.setup();
		const { container } = renderSelector({
			resourceType: "server",
			resourceId: "srv1",
			resourceName: "postgres-main",
		});

		const removeBtn = container.querySelector("button");
		expect(removeBtn).toBeTruthy();
		await user.click(removeBtn!);

		expect(mocks.removeTag).toHaveBeenCalledWith("tag1");
		expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
		expect(mocks.toastSuccess).toHaveBeenCalledWith(
			"Removed db from postgres-main",
			expect.objectContaining({
				action: expect.objectContaining({ label: "Undo" }),
			}),
		);
	});

	it("renders read-only without tags.manage while allowing chip filter click", async () => {
		mocks.canManageTags = false;
		const onTagClick = vi.fn();
		const user = userEvent.setup();
		renderSelector({ resourceType: "server", resourceId: "srv1", onTagClick });

		expect(screen.queryByRole("button", { name: "Tag" })).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "db" }));
		expect(onTagClick).toHaveBeenCalledWith("db");
	});
});
