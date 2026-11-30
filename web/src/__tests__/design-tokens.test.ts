import { describe, expect, it } from "vitest";
import css from "../index.css?raw";
import main from "../main.tsx?raw";

function tokenBlock(selector: ":root" | ".dark") {
	const start = css.indexOf(`${selector} {`);
	const end = css.indexOf("\n}", start);

	if (start === -1 || end === -1) {
		throw new Error(`missing ${selector} block`);
	}

	return css.slice(start, end);
}

const root = tokenBlock(":root");
const dark = tokenBlock(".dark");

const tokens = [
	"--background: #0b0d0c;",
	"--foreground: #eef2ef;",
	"--card: #111413;",
	"--popover: #1c211f;",
	"--primary: #3ddc84;",
	"--primary-foreground: #06140c;",
	"--secondary: #171b19;",
	"--muted: #171b19;",
	"--muted-foreground: #9aa39e;",
	"--accent: #171b19;",
	"--accent-soft: #3ddc841f;",
	"--destructive: #f2555a;",
	"--destructive-foreground: #eef2ef;",
	"--border: #232926;",
	"--border-strong: #2e3833;",
	"--input: #232926;",
	"--ring: #3ddc84;",
	"--success: #3ddc84;",
	"--warning: #f5b83d;",
	"--info: #5aa9f2;",
	"--subtle: #808a84;",
	"--radius: 0.5rem;",
];

describe("design tokens", () => {
	it.each(tokens)("defines %s in both themes", (token) => {
		expect(root).toContain(token);
		expect(dark).toContain(token);
	});

	it("keeps the destructive foreground readable on the danger color", () => {
		expect(dark).not.toContain("--destructive-foreground: #f2555a;");
	});

	it("uses the Geist fonts", () => {
		expect(css).toContain('"Geist Variable"');
		expect(css).toContain('"Geist Mono Variable"');
	});

	it("imports the Geist packages at the entry point", () => {
		expect(main).toContain('import "@fontsource-variable/geist";');
		expect(main).toContain('import "@fontsource-variable/geist-mono";');
	});
});
