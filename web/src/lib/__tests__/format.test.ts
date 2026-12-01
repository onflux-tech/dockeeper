import { describe, expect, it } from "vitest";
import { formatBytes, formatCpuMem } from "../format";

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
