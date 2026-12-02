import { describe, expect, it } from "vitest";
import type { ConnectivityDetails, ServerConnectivityRawRecord } from "@/types/pocketbase";
import { formatClock } from "@/lib/overview";
import {
	BAR_FAILED_PX,
	BAR_FLAT_PX,
	BAR_MAX_PX,
	BAR_MIN_PX,
	INTERNET_PROBE_TARGET,
	latestFailure,
	latestGatewayMethod,
	percentile95,
	probeP95,
	probeSeries,
	probeSummaryLabel,
	probeValue,
} from "../connectivity-history";

function sample(overrides: Partial<ServerConnectivityRawRecord> = {}): ServerConnectivityRawRecord {
	return {
		id: "s",
		server: "srv-1",
		timestamp: "2026-12-02 10:00:00.000Z",
		internet_ok: true,
		internet_ms: 20,
		dns_ok: true,
		dns_ms: 5,
		gateway_ok: true,
		gateway_ms: 1,
		gateway_method: "icmp",
		error: "",
		...overrides,
	} as ServerConnectivityRawRecord;
}

function internet(ms: number, ok = true): ServerConnectivityRawRecord {
	return sample({ internet_ms: ms, internet_ok: ok });
}

describe("probeSeries", () => {
	it("scales successful samples between the window minimum and maximum", () => {
		const bars = probeSeries([internet(10), internet(20), internet(30)], "internet");

		expect(bars.map((bar) => bar.height)).toEqual([BAR_MIN_PX, 13, BAR_MAX_PX]);
		expect(bars.every((bar) => !bar.failed)).toBe(true);
	});

	it("draws a flat window at the middle height", () => {
		const bars = probeSeries([internet(15), internet(15)], "internet");
		expect(bars.map((bar) => bar.height)).toEqual([BAR_FLAT_PX, BAR_FLAT_PX]);
	});

	it("draws failures full height and keeps them out of the scale", () => {
		const bars = probeSeries(
			[internet(10), internet(3000, false), internet(30), internet(20)],
			"internet",
		);

		expect(bars.map((bar) => bar.height)).toEqual([BAR_MIN_PX, BAR_FAILED_PX, BAR_MAX_PX, 13]);
		expect(bars.map((bar) => bar.failed)).toEqual([false, true, false, false]);
	});

	it("rounds heights to whole pixels", () => {
		const bars = probeSeries([internet(10), internet(17), internet(40)], "internet");
		expect(bars.map((bar) => bar.height)).toEqual([BAR_MIN_PX, 10, BAR_MAX_PX]);
	});

	it("flags only the newest bar as the latest", () => {
		const bars = probeSeries([internet(10), internet(20), internet(30)], "internet");
		expect(bars.map((bar) => bar.latest)).toEqual([false, false, true]);
	});

	it("keeps the latest flag on a failed newest bar", () => {
		const bars = probeSeries([internet(10), internet(0, false)], "internet");
		expect(bars[1]).toMatchObject({ failed: true, latest: true });
	});

	it("reads each probe from its own columns", () => {
		const samples = [sample({ dns_ms: 5 }), sample({ dns_ms: 15, dns_ok: false })];
		const bars = probeSeries(samples, "dns");
		expect(bars.map((bar) => bar.failed)).toEqual([false, true]);
	});

	it("keeps only the newest sixty samples", () => {
		const samples = [
			...Array.from({ length: 74 }, (_, index) => internet(index + 1)),
			internet(0, false),
		];
		const bars = probeSeries(samples, "internet");
		expect(bars).toHaveLength(60);
		expect(bars[59]).toMatchObject({ failed: true, latest: true });
	});

	it("is empty without samples", () => {
		expect(probeSeries([], "internet")).toEqual([]);
	});

	it("draws a window of only failures at the failure height", () => {
		const bars = probeSeries([internet(5, false), internet(6, false)], "internet");
		expect(bars.map((bar) => bar.height)).toEqual([BAR_FAILED_PX, BAR_FAILED_PX]);
	});
});

describe("percentile95", () => {
	it("uses the nearest rank", () => {
		const values = Array.from({ length: 20 }, (_, index) => index + 1);
		expect(percentile95(values)).toBe(19);
		const sixty = Array.from({ length: 60 }, (_, index) => index + 1);
		expect(percentile95(sixty)).toBe(57);
	});

	it("does not need sorted input", () => {
		expect(percentile95([30, 10, 20])).toBe(30);
	});

	it("returns the only value for a single sample", () => {
		expect(percentile95([42])).toBe(42);
	});

	it("is null without values", () => {
		expect(percentile95([])).toBeNull();
	});
});

describe("probeP95", () => {
	it("ignores failed samples", () => {
		const samples = [internet(10), internet(5000, false), internet(20)];
		expect(probeP95(samples, "internet")).toBe(20);
	});

	it("is null when every sample failed", () => {
		expect(probeP95([internet(10, false)], "internet")).toBeNull();
	});
});

describe("latestFailure", () => {
	it("is null without failures", () => {
		expect(latestFailure([internet(10)], "internet")).toBeNull();
	});

	it("counts failures and reports the time of the most recent one in local time", () => {
		const earlier = new Date(2026, 11, 2, 9, 5).toISOString().replace("T", " ");
		const later = new Date(2026, 11, 2, 9, 41).toISOString().replace("T", " ");
		const samples = [
			sample({ dns_ok: false, timestamp: earlier }),
			sample({ dns_ok: true, timestamp: "2026-12-02 09:20:00.000Z" }),
			sample({ dns_ok: false, timestamp: later }),
		];

		const failure = latestFailure(samples, "dns");

		expect(failure?.count).toBe(2);
		expect(formatClock(failure?.at ?? "")).toBe("09:41");
	});
});

describe("probeValue", () => {
	const details: ConnectivityDetails = { internet: { ok: true, ms: 33 } };

	it("uses the latest sample when it succeeded", () => {
		expect(probeValue([internet(10), internet(25)], details, "internet")).toBe(25);
	});

	it("is null when the latest sample failed", () => {
		expect(probeValue([internet(10), internet(25, false)], details, "internet")).toBeNull();
	});

	it("falls back to the server details without history", () => {
		expect(probeValue([], details, "internet")).toBe(33);
		expect(probeValue([], { internet: { ok: false, ms: 33 } }, "internet")).toBeNull();
		expect(probeValue([], null, "internet")).toBeNull();
		expect(probeValue([], details, "dns")).toBeNull();
	});
});

describe("latestGatewayMethod", () => {
	it("reads the method of the newest sample", () => {
		const samples = [sample({ gateway_method: "icmp" }), sample({ gateway_method: "arp" })];
		expect(latestGatewayMethod(samples)).toBe("arp");
	});

	it("is empty without samples or method", () => {
		expect(latestGatewayMethod([])).toBe("");
		expect(latestGatewayMethod([sample({ gateway_method: "" })])).toBe("");
	});
});

describe("probeSummaryLabel", () => {
	it("summarizes the window for assistive tech", () => {
		const samples = [internet(10), internet(20), internet(30, false)];
		expect(probeSummaryLabel("Internet", samples, null, "internet")).toBe(
			"Internet latency, last 60 minutes: latest unavailable, p95 20 ms, 1 failure",
		);
	});

	it("pluralizes failures and reports values", () => {
		const samples = [internet(10, false), internet(20, false), internet(30)];
		expect(probeSummaryLabel("Internet", samples, null, "internet")).toBe(
			"Internet latency, last 60 minutes: latest 30 ms, p95 30 ms, 2 failures",
		);
	});

	it("says there is no history when there are no samples", () => {
		expect(probeSummaryLabel("DNS", [], null, "dns")).toBe(
			"DNS latency, last 60 minutes: no history, latest unavailable",
		);
		expect(probeSummaryLabel("DNS", [], { dns: { ok: true, ms: 7 } }, "dns")).toBe(
			"DNS latency, last 60 minutes: no history, latest 7 ms",
		);
	});
});

describe("INTERNET_PROBE_TARGET", () => {
	it("mirrors the agent probe target", () => {
		expect(INTERNET_PROBE_TARGET).toBe("TCP 1.1.1.1:443");
	});
});
