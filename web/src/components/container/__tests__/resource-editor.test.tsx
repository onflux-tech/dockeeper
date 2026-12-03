import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ResourceEditor } from "../resource-editor";
import type { ContainerRecord } from "@/types/pocketbase";

const container = {
	id: "c1",
	name: "api-web-1",
	resource_limits: { cpu_limit: 2, mem_limit: 536870912, pids_limit: 100 },
} as unknown as ContainerRecord;

describe("ResourceEditor", () => {
	it.each([{ readOnly: true }, { readOnly: false }])(
		"locks every limit control when read only is $readOnly",
		({ readOnly }) => {
			render(<ResourceEditor container={container} isLoading={false} readOnly={readOnly} />);

			const inputs = screen.getAllByRole("spinbutton");
			const sliders = screen.getAllByRole("slider");
			expect(inputs).toHaveLength(3);
			expect(sliders).toHaveLength(3);
			for (const input of inputs) {
				expect(input).toHaveProperty("disabled", readOnly);
			}
			for (const slider of sliders) {
				expect(slider.hasAttribute("data-disabled")).toBe(readOnly);
			}
		},
	);
});
