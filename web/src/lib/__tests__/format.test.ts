import { describe, expect, it } from "vitest";
import { formatBytes, formatCpuMem, ageInWords, agoLabel } from "../format";

describe("formatBytes", () => {
	it("handles zero, invalid, and values at or above petabyte without undefined units", () => {
		expect(formatBytes(0)).toBe("0 B");
		expect(formatBytes(-5)).toBe("0 B");
		expect(formatBytes(Number.NaN)).toBe("0 B");
		expect(formatBytes(1024 ** 4)).toBe("1.0 TB");
		expect(formatBytes(1024 ** 5 * 3)).toBe("3.0 PB");
		expect(formatBytes(1024 ** 6)).toBe("1024.0 PB");
		expect(formatBytes(1024 ** 6)).not.toContain("undefined");
	});
});

describe("formatCpuMem", () => {
	it("omits the separator when only one value is present", () => {
		expect(formatCpuMem(0, 1024)).toBe("1.0 KB");
		expect(formatCpuMem(2.5, 0)).toBe("2.5%");
		expect(formatCpuMem(2.5, 1024)).toBe("2.5% · 1.0 KB");
		expect(formatCpuMem(0, 0)).toBe("—");
	});
});

describe("compact ages", () => {
	const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

	it("matches the wording of the storage and process screens", () => {
		expect(agoLabel(ago(5_000))).toBe("just now");
		expect(agoLabel(ago(12 * 60_000))).toBe("12 min ago");
		expect(agoLabel(ago(22 * 3_600_000))).toBe("22h ago");
		expect(agoLabel(ago(3 * 86_400_000))).toBe("3 d ago");
		expect(agoLabel(undefined)).toBe("never");
	});

	it("writes image ages in words", () => {
		expect(ageInWords(ago(3 * 86_400_000))).toBe("3 days ago");
		expect(ageInWords(ago(14 * 86_400_000))).toBe("2 weeks ago");
		expect(ageInWords(ago(95 * 86_400_000))).toBe("3 months ago");
		expect(ageInWords(ago(400 * 86_400_000))).toBe("1 year ago");
		expect(ageInWords(ago(3_600_000))).toBe("1 hour ago");
		expect(ageInWords("")).toBe("—");
	});
});
