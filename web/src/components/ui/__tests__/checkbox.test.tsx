import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Checkbox } from "../checkbox";
import { Switch } from "../switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../tooltip";

describe("shared control recipes", () => {
	it("draws a dash while indeterminate and a check when checked", () => {
		const { rerender } = render(<Checkbox aria-label="all" checked="indeterminate" />);
		const box = screen.getByRole("checkbox", { name: "all" });

		expect(box.querySelector(".lucide-minus")).not.toBeNull();
		expect(box.querySelector(".lucide-check")).toBeNull();

		rerender(<Checkbox aria-label="all" checked />);

		expect(box.querySelector(".lucide-check")).not.toBeNull();
		expect(box.querySelector(".lucide-minus")).toBeNull();
	});

	it("draws the switch off state with a small grey knob", () => {
		render(<Switch aria-label="Internal" />);
		const toggle = screen.getByRole("switch", { name: "Internal" });

		expect(toggle).toHaveClass("data-[state=unchecked]:bg-secondary");
		expect(toggle.firstElementChild).toHaveClass(
			"group-data-[size=default]/switch:size-3.5",
			"data-[state=unchecked]:bg-subtle",
		);
	});

	it("moves a white knob to the right when the switch is on", () => {
		render(<Switch aria-label="Enabled" checked />);
		const toggle = screen.getByRole("switch", { name: "Enabled" });

		expect(toggle).toHaveClass(
			"data-[state=checked]:bg-primary",
			"data-[size=default]:h-[18px]",
			"data-[size=default]:w-8",
		);
		expect(toggle.firstElementChild).toHaveAttribute("data-state", "checked");
		expect(toggle.firstElementChild).toHaveClass(
			"data-[state=checked]:translate-x-3.5",
			"data-[state=checked]:bg-white",
		);
	});

	it("keeps the focus border on a switch that is off", () => {
		render(<Switch aria-label="Internal" />);

		expect(screen.getByRole("switch", { name: "Internal" })).toHaveClass(
			"data-[state=unchecked]:focus-visible:border-ring",
		);
	});

	it("draws the tooltip without an arrow", () => {
		render(
			<TooltipProvider>
				<Tooltip open>
					<TooltipTrigger>Restart</TooltipTrigger>
					<TooltipContent>Restart api</TooltipContent>
				</Tooltip>
			</TooltipProvider>,
		);

		const content = document.querySelector('[data-slot="tooltip-content"]');

		expect(content).toHaveTextContent("Restart api");
		expect(content?.querySelector("svg")).toBeNull();
	});
});
