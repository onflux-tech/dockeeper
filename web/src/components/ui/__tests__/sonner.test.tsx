import { render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { describe, expect, it } from "vitest";
import { Toaster } from "../sonner";

describe("Toaster", () => {
	it("keeps the close button of a lasting toast out of sight until hover or focus", async () => {
		render(<Toaster />);

		toast.error("Prune failed", { closeButton: true, duration: Number.POSITIVE_INFINITY });

		const close = await screen.findByRole("button", { name: "Close toast" });
		expect(close).toHaveClass(
			"opacity-0!",
			"group-hover/toast:opacity-100!",
			"focus-visible:opacity-100!",
			"[@media(hover:none)]:opacity-100!",
		);
		expect(close.closest("[data-sonner-toast]")).toHaveClass("group/toast");
	});
});
