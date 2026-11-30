import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PageHeader } from "../page-header";

describe("PageHeader", () => {
	it("renders the title with the prototype type scale", () => {
		const { container } = render(<PageHeader title="Servers" subtitle="6 servers" />);

		const heading = container.querySelector("h1");
		expect(heading).toHaveClass("text-[28px]");
		expect(heading).toHaveClass("leading-[normal]");
		expect(heading).toHaveClass("font-semibold");
		expect(heading).toHaveClass("tracking-[-0.6px]");
	});

	it("renders the subtitle with the prototype type scale", () => {
		render(<PageHeader title="Servers" subtitle="6 servers" />);

		const subtitle = screen.getByText("6 servers");
		expect(subtitle).toHaveClass("text-[15px]");
		expect(subtitle).toHaveClass("leading-[normal]");
		expect(subtitle).toHaveClass("text-muted-foreground");
	});

	it("keeps the title and the subtitle six pixels apart", () => {
		const { container } = render(<PageHeader title="Servers" subtitle="6 servers" />);

		const block = container.querySelector("h1")?.parentElement;
		expect(block).toHaveClass("gap-1.5");
	});
	it("aligns the actions to the bottom of the title block", () => {
		const { container } = render(
			<PageHeader
				title="Servers"
				subtitle="6 servers"
				actions={<button type="button">Add server</button>}
			/>,
		);

		const root = container.querySelector("header");
		expect(root).toHaveClass("items-end");
		expect(root).toHaveClass("justify-between");
		expect(screen.getByRole("button", { name: "Add server" })).toBeInTheDocument();
	});

	it("omits the subtitle and the actions when they are not given", () => {
		const { container } = render(<PageHeader title="Servers" />);

		expect(container.querySelectorAll("h1")).toHaveLength(1);
		expect(container.querySelectorAll("header > div")).toHaveLength(1);
	});
});
