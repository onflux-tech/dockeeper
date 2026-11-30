import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field } from "../field";

describe("Field", () => {
	it("links the label to the input", () => {
		render(<Field label="Server name" />);

		expect(screen.getByLabelText("Server name")).toBeInTheDocument();
	});

	it("describes the error and marks the input invalid", () => {
		render(<Field label="Server name" error="Use only letters and dashes" />);

		const input = screen.getByLabelText("Server name");

		expect(input).toHaveAttribute("aria-invalid", "true");
		expect(input).toHaveAccessibleDescription("Use only letters and dashes");
	});
});
