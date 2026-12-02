import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PasswordInput } from "../password-input";

describe("PasswordInput", () => {
	it("hides the password by default", () => {
		render(<PasswordInput aria-label="Password" />);
		expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
		expect(screen.getByRole("button", { name: "Show password" })).toHaveAttribute(
			"aria-pressed",
			"false",
		);
	});

	it("toggles the type and aria-pressed while keeping a fixed label", async () => {
		const user = userEvent.setup();
		render(<PasswordInput aria-label="Password" />);

		await user.click(screen.getByRole("button", { name: "Show password" }));
		expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
		expect(screen.getByRole("button", { name: "Show password" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);

		await user.click(screen.getByRole("button", { name: "Show password" }));
		expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
	});

	it("never submits the surrounding form", async () => {
		const user = userEvent.setup();
		const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
		render(
			<form onSubmit={onSubmit}>
				<PasswordInput aria-label="Password" />
			</form>,
		);

		const button = screen.getByRole("button", { name: "Show password" });
		expect(button).toHaveAttribute("type", "button");
		await user.click(button);
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("forwards the ref, the value and the invalid state to the input", () => {
		const ref = createRef<HTMLInputElement>();
		render(
			<PasswordInput
				ref={ref}
				aria-label="Password"
				aria-invalid
				aria-describedby="hint"
				autoComplete="new-password"
				placeholder="choose a strong password"
				defaultValue="secret"
			/>,
		);

		const input = screen.getByLabelText("Password");
		expect(ref.current).toBe(input);
		expect(input).toHaveValue("secret");
		expect(input).toHaveAttribute("aria-invalid", "true");
		expect(input).toHaveAttribute("aria-describedby", "hint");
		expect(input).toHaveAttribute("autocomplete", "new-password");
		expect(input).toHaveAttribute("placeholder", "choose a strong password");
	});

	it("reserves room for the toggle and lets the error border win over the focus one", () => {
		render(<PasswordInput aria-label="Password" className="h-10 px-3" />);
		const input = screen.getByLabelText("Password");
		expect(input.className).toContain("pr-10");
		expect(input.className).toContain("px-3");
		expect(input.className).toContain("h-10");
		expect(input.className).toContain("focus-visible:aria-invalid:border-destructive");
		expect(input.className).toContain("focus-visible:ring-0");
	});
});
