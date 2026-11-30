import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
} from "../alert-dialog";
import { badgeVariants } from "../badge-variants";
import { buttonVariants } from "../button-variants";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "../dropdown-menu";
import { Input } from "../input";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../select";
import { Skeleton } from "../skeleton";
import { tabsTriggerVariants } from "../tabs-variants";
import { Textarea } from "../textarea";

describe("design recipes", () => {
	it("uses the soft danger button", () => {
		expect(buttonVariants({ variant: "destructive" })).toContain("bg-destructive/12");
		expect(buttonVariants({ variant: "destructive" })).toContain("text-destructive");
	});

	it("keeps status badges on their semantic tone", () => {
		expect(badgeVariants({ variant: "online" })).toContain("bg-success/12");
		expect(badgeVariants({ variant: "degraded" })).toContain("bg-warning/12");
		expect(badgeVariants({ variant: "offline" })).toContain("bg-destructive/12");
		expect(badgeVariants({ variant: "syncing" })).toContain("bg-info/12");
	});

	it("renders dialogs on the card surface with radius 12", () => {
		render(
			<Dialog open>
				<DialogContent>
					<DialogTitle>Prune images</DialogTitle>
					<DialogDescription>Frees disk space.</DialogDescription>
				</DialogContent>
			</Dialog>,
		);

		expect(document.querySelector('[data-slot="dialog-content"]')).toHaveClass(
			"bg-card",
			"rounded-xl",
			"border",
		);
	});

	it("renders alert dialogs on the card surface with a soft danger action", () => {
		render(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Delete user</AlertDialogTitle>
					<AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
					<AlertDialogAction variant="destructive">Delete</AlertDialogAction>
				</AlertDialogContent>
			</AlertDialog>,
		);

		expect(document.querySelector('[data-slot="alert-dialog-content"]')).toHaveClass(
			"bg-card",
			"rounded-xl",
			"border",
		);
		expect(screen.getByRole("button", { name: "Delete" })).toHaveClass(
			"bg-destructive/12",
			"text-destructive",
		);
	});

	it("renders selects on the strong popover surface", () => {
		render(
			<Select open>
				<SelectTrigger>
					<SelectValue placeholder="Pick a server" />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value="a">Server A</SelectItem>
				</SelectContent>
			</Select>,
		);

		expect(document.querySelector('[data-slot="select-content"]')).toHaveClass(
			"bg-popover",
			"border-border-strong",
			"rounded-[10px]",
			"shadow-menu",
		);
		expect(document.querySelector('[data-slot="select-trigger"]')).toHaveClass(
			"bg-card",
			"rounded-lg",
		);
	});

	it("renders textareas on the card surface", () => {
		const { container } = render(<Textarea />);

		expect(container.firstChild).toHaveClass("bg-card", "rounded-lg");
	});

	it("renders menus on the strong popover surface", () => {
		render(
			<DropdownMenu open>
				<DropdownMenuTrigger>Open</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>Item</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>,
		);

		expect(document.querySelector('[data-slot="dropdown-menu-content"]')).toHaveClass(
			"bg-popover",
			"border-border-strong",
			"rounded-[10px]",
			"shadow-menu",
		);
	});

	it("keeps dropdown items from resizing on focus", () => {
		render(
			<DropdownMenu open>
				<DropdownMenuTrigger>Open</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>Edit</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>,
		);

		const item = screen.getByRole("menuitem", { name: "Edit" });
		expect(item).toHaveClass("focus:bg-secondary");
		expect(item.className).not.toMatch(/focus:font-(semibold|bold)/);
	});

	it("renders popovers on the strong popover surface", () => {
		render(
			<Popover open>
				<PopoverTrigger>Open</PopoverTrigger>
				<PopoverContent>Content</PopoverContent>
			</Popover>,
		);

		expect(document.querySelector('[data-slot="popover-content"]')).toHaveClass(
			"bg-popover",
			"border-border-strong",
			"rounded-[10px]",
			"shadow-menu",
			"p-4",
		);
	});

	it("keeps the mobile input font from triggering auto zoom", () => {
		const { container } = render(<Input />);

		expect(container.firstChild).toHaveClass("bg-card", "rounded-lg", "text-base", "md:text-sm");
	});

	it("uses the muted skeleton", () => {
		const { container } = render(<Skeleton />);

		expect(container.firstChild).toHaveClass("bg-accent", "rounded-sm");
	});

	it("underlines the active tab with the primary color", () => {
		expect(tabsTriggerVariants).toContain("data-[state=active]:border-primary");
		expect(tabsTriggerVariants).toContain("data-[state=active]:text-foreground");
	});
});
