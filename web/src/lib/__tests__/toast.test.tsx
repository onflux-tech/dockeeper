import { act, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import { failToast, leaveToast } from "../toast";

describe("toast helpers", () => {
	afterEach(() => act(() => void toast.dismiss()));

	it("lets go of the toast before running its action", () => {
		const button = document.body.appendChild(document.createElement("button"));
		button.focus();
		let focused: Element | null = null;

		leaveToast(() => {
			focused = document.activeElement;
		});

		expect(focused).toBe(document.body);
		button.remove();
	});

	it("keeps a failure up until it is acted on or closed", async () => {
		render(<Toaster />);

		act(() => failToast("Remove failed: boom"));

		expect(await screen.findByRole("button", { name: "Close toast" })).toBeInTheDocument();
	});
});
