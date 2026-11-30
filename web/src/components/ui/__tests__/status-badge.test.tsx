import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatusBadge } from "../status-badge";

describe("StatusBadge", () => {
	it.each([
		["online", "Online"],
		["degraded", "Degraded"],
		["offline", "Offline"],
		["syncing", "Syncing"],
	] as const)("renders the %s status", (status, label) => {
		const { container } = render(<StatusBadge status={status} />);

		expect(screen.getByText(label)).toHaveAttribute("data-variant", status);
		expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
	});
});
