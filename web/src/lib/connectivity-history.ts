import type { ConnectivityDetails, ServerConnectivityRawRecord } from "@/types/pocketbase";

export type ProbeName = "internet" | "dns" | "gateway";

export const INTERNET_PROBE_TARGET = "TCP 1.1.1.1:443";
export const BAR_MIN_PX = 8;
export const BAR_MAX_PX = 18;
export const BAR_FLAT_PX = 12;
export const BAR_FAILED_PX = 24;
export const WINDOW_SAMPLES = 60;

export interface SparkBar {
	height: number;
	failed: boolean;
	latest: boolean;
}

export interface ProbeFailure {
	count: number;
	at: Date;
}

interface Reading {
	ok: boolean;
	ms: number;
}

function reading(sample: ServerConnectivityRawRecord, probe: ProbeName): Reading {
	switch (probe) {
		case "internet":
			return { ok: sample.internet_ok, ms: sample.internet_ms };
		case "dns":
			return { ok: sample.dns_ok, ms: sample.dns_ms };
		default:
			return { ok: sample.gateway_ok, ms: sample.gateway_ms };
	}
}

function windowOf(samples: ServerConnectivityRawRecord[]): ServerConnectivityRawRecord[] {
	return samples.slice(-WINDOW_SAMPLES);
}

function successfulMs(samples: ServerConnectivityRawRecord[], probe: ProbeName): number[] {
	return windowOf(samples)
		.map((sample) => reading(sample, probe))
		.filter((item) => item.ok)
		.map((item) => item.ms);
}

export function probeSeries(samples: ServerConnectivityRawRecord[], probe: ProbeName): SparkBar[] {
	const window = windowOf(samples);
	const values = successfulMs(window, probe);
	const min = values.length > 0 ? Math.min(...values) : 0;
	const max = values.length > 0 ? Math.max(...values) : 0;

	return window.map((sample, index) => {
		const item = reading(sample, probe);
		const latest = index === window.length - 1;
		if (!item.ok) return { height: BAR_FAILED_PX, failed: true, latest };
		if (max === min) return { height: BAR_FLAT_PX, failed: false, latest };
		const scaled = BAR_MIN_PX + ((item.ms - min) / (max - min)) * (BAR_MAX_PX - BAR_MIN_PX);
		return { height: Math.round(scaled), failed: false, latest };
	});
}

export function percentile95(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const rank = Math.ceil(0.95 * sorted.length);
	return sorted[rank - 1] ?? null;
}

export function probeP95(samples: ServerConnectivityRawRecord[], probe: ProbeName): number | null {
	return percentile95(successfulMs(samples, probe));
}

export function latestFailure(
	samples: ServerConnectivityRawRecord[],
	probe: ProbeName,
): ProbeFailure | null {
	const failed = windowOf(samples).filter((sample) => !reading(sample, probe).ok);
	const last = failed[failed.length - 1];
	if (!last) return null;
	return { count: failed.length, at: new Date(last.timestamp) };
}

export function probeValue(
	samples: ServerConnectivityRawRecord[],
	details: ConnectivityDetails | null | undefined,
	probe: ProbeName,
): number | null {
	const latest = samples[samples.length - 1];
	if (latest) {
		const item = reading(latest, probe);
		return item.ok ? item.ms : null;
	}
	const detail = details?.[probe];
	return detail?.ok ? detail.ms : null;
}

export function latestGatewayMethod(samples: ServerConnectivityRawRecord[]): string {
	return samples[samples.length - 1]?.gateway_method ?? "";
}

export function probeSummaryLabel(
	name: string,
	samples: ServerConnectivityRawRecord[],
	details: ConnectivityDetails | null | undefined,
	probe: ProbeName,
): string {
	const value = probeValue(samples, details, probe);
	const latest = value === null ? "latest unavailable" : `latest ${value} ms`;
	const prefix = `${name} latency, last 60 minutes:`;

	if (samples.length === 0) return `${prefix} no history, ${latest}`;

	const p95 = probeP95(samples, probe);
	const failures = latestFailure(samples, probe)?.count ?? 0;
	return [
		`${prefix} ${latest}`,
		p95 === null ? "p95 unavailable" : `p95 ${p95} ms`,
		`${failures} ${failures === 1 ? "failure" : "failures"}`,
	].join(", ");
}
