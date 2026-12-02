import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	HealthCheckRecord,
	ServerConnectivityRawRecord,
	ServerRecord,
} from "@/types/pocketbase";
import { ConnectivityStrip } from "../connectivity-strip";

const mocks = vi.hoisted(() => ({
	capabilities: new Set<string>(),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => mocks.capabilities.has(capability),
}));

const NOW = new Date("2026-12-02T12:00:00.000Z");

function makeServer(overrides: Partial<ServerRecord> = {}): ServerRecord {
	return {
		id: "srv-1",
		name: "Edge",
		connectivity_status: "healthy",
		connectivity_checked_at: new Date(NOW.getTime() - 32_000).toISOString(),
		connectivity_details: {
			internet: { ok: true, ms: 18 },
			dns: { ok: true, ms: 4 },
			gateway: { ok: true, ms: 1 },
			http: { ok: 5, total: 6, latency_ms: 42.4 },
		},
		...overrides,
	} as ServerRecord;
}

function makeSample(
	index: number,
	overrides: Partial<ServerConnectivityRawRecord> = {},
): ServerConnectivityRawRecord {
	return {
		id: `s-${index}`,
		server: "srv-1",
		timestamp: new Date(NOW.getTime() - (60 - index) * 60_000).toISOString(),
		internet_ok: true,
		internet_ms: 10 + (index % 5) * 5,
		dns_ok: true,
		dns_ms: 4,
		gateway_ok: true,
		gateway_ms: 1,
		gateway_method: "icmp",
		error: "",
		...overrides,
	} as ServerConnectivityRawRecord;
}

function makeSamples(
	count: number,
	overrides: (index: number) => Partial<ServerConnectivityRawRecord> = () => ({}),
) {
	return Array.from({ length: count }, (_, index) => makeSample(index, overrides(index)));
}

function makeCheck(overrides: Partial<HealthCheckRecord>): HealthCheckRecord {
	return {
		id: "k-1",
		name: "storefront",
		server: "srv-1",
		check_type: "http",
		enabled: true,
		status: "healthy",
		...overrides,
	} as HealthCheckRecord;
}

function renderStrip(
	props: Partial<React.ComponentProps<typeof ConnectivityStrip>> = {},
	capabilities: string[] = [],
) {
	mocks.capabilities = new Set(capabilities);
	return render(
		<MemoryRouter>
			<ConnectivityStrip
				server={makeServer()}
				samples={makeSamples(60)}
				checks={[]}
				checksKnown
				{...props}
			/>
		</MemoryRouter>,
	);
}

function probe(name: string): HTMLElement {
	return screen.getByRole("group", { name });
}

describe("ConnectivityStrip", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(NOW);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("state block", () => {
		it("shows the healthy state and when it was last checked", () => {
			renderStrip();

			expect(screen.getByText("Connectivity healthy")).toBeInTheDocument();
			expect(screen.getByText("Checked 32s ago · every 60 s")).toBeInTheDocument();
		});

		it("shows the degraded state with a warning tone", () => {
			renderStrip({ server: makeServer({ connectivity_status: "degraded" }) });

			const label = screen.getByText("Connectivity degraded");
			expect(label.parentElement?.querySelector(".text-warning")).not.toBeNull();
		});

		it("shows the unknown state when nothing was reported", () => {
			renderStrip({
				server: makeServer({ connectivity_status: "unknown", connectivity_checked_at: "" }),
			});

			const label = screen.getByText("Connectivity unknown");
			expect(label.parentElement?.querySelector(".text-muted-foreground")).not.toBeNull();
			expect(screen.getByText("Checked never · every 60 s")).toBeInTheDocument();
		});

		it("offers the alert link only with alerts.manage", () => {
			const { unmount } = renderStrip({}, []);
			expect(
				screen.queryByRole("link", { name: /alert on connectivity/i }),
			).not.toBeInTheDocument();
			unmount();

			renderStrip({}, ["alerts.manage"]);
			expect(screen.getByRole("link", { name: /alert on connectivity/i })).toHaveAttribute(
				"href",
				"/alerts",
			);
		});
	});

	describe("probes", () => {
		it("draws up to sixty bars with the newest highlighted", () => {
			renderStrip();

			const internet = probe("Internet");
			const graphic = within(internet).getByRole("img");
			const bars = graphic.querySelectorAll("span");

			expect(bars).toHaveLength(60);
			expect(bars[59]).toHaveClass("bg-primary");
			expect(bars[58]).toHaveClass("bg-primary/40");
			expect(within(internet).getByText("30 ms")).toBeInTheDocument();
		});

		it("draws failed samples full height in the destructive color", () => {
			renderStrip({
				samples: makeSamples(60, (index) => (index === 40 ? { dns_ok: false, dns_ms: 3000 } : {})),
			});

			const bars = within(probe("DNS")).getByRole("img").querySelectorAll("span");
			expect(bars[40]).toHaveClass("bg-destructive");
			expect(bars[40]).toHaveStyle({ height: "24px" });
			expect(bars[39]).not.toHaveClass("bg-destructive");
		});

		it("describes the window for assistive tech", () => {
			renderStrip();

			expect(within(probe("Internet")).getByRole("img")).toHaveAttribute(
				"aria-label",
				expect.stringMatching(
					/^Internet latency, last 60 minutes: latest \d+ ms, p95 \d+ ms, 0 failures$/,
				),
			);
		});

		it("shows the target and the 95th percentile for the internet probe", () => {
			renderStrip({ samples: makeSamples(20, (index) => ({ internet_ms: index + 1 })) });

			expect(
				within(probe("Internet")).getByText("TCP 1.1.1.1:443 · p95 19 ms"),
			).toBeInTheDocument();
		});

		it("reports failed lookups with the time of the latest one", () => {
			const failedAt = new Date(2026, 11, 2, 9, 41);
			renderStrip({
				samples: [
					makeSample(1),
					makeSample(2, { dns_ok: false, timestamp: failedAt.toISOString() }),
					makeSample(3),
				],
			});

			expect(within(probe("DNS")).getByText("1 failed lookup at 09:41")).toBeInTheDocument();
		});

		it("pluralizes failed lookups", () => {
			renderStrip({
				samples: [
					makeSample(1, { dns_ok: false }),
					makeSample(2, { dns_ok: false, timestamp: new Date(2026, 11, 2, 11, 5).toISOString() }),
				],
			});

			expect(within(probe("DNS")).getByText("2 failed lookups at 11:05")).toBeInTheDocument();
		});

		it("shows the percentile for DNS when nothing failed", () => {
			renderStrip();
			expect(within(probe("DNS")).getByText("p95 4 ms")).toBeInTheDocument();
		});

		it("names the gateway method of the latest sample", () => {
			renderStrip({ samples: [makeSample(1, { gateway_method: "arp" })] });
			expect(within(probe("Gateway")).getByText("Default gateway · via arp")).toBeInTheDocument();
		});

		it("drops the method when the samples do not carry one", () => {
			renderStrip({ samples: [makeSample(1, { gateway_method: "" })] });
			expect(within(probe("Gateway")).getByText("Default gateway")).toBeInTheDocument();
		});

		it("shows a neutral trace and the last known value without history", () => {
			renderStrip({ samples: [] });

			const internet = probe("Internet");
			const graphic = within(internet).getByRole("img");
			expect(graphic.querySelectorAll("span")).toHaveLength(0);
			expect(graphic).toHaveAttribute(
				"aria-label",
				"Internet latency, last 60 minutes: no history, latest 18 ms",
			);
			expect(within(internet).getByText("18 ms")).toBeInTheDocument();
			expect(within(internet).getByText("TCP 1.1.1.1:443 · p95 —")).toBeInTheDocument();
		});

		it("shows a dash when the latest probe failed", () => {
			renderStrip({
				samples: [makeSample(1), makeSample(2, { internet_ok: false })],
			});

			expect(within(probe("Internet")).getByText("—")).toBeInTheDocument();
		});
	});

	describe("fidelity to the frame", () => {
		it("sets every measured value in mono", () => {
			renderStrip({ samples: [] });

			for (const value of ["18 ms", "4 ms", "1 ms", "5 / 6"]) {
				expect(screen.getByText(value)).toHaveClass("font-mono");
			}
		});

		it("paints the failed lookup note in the muted tone", () => {
			renderStrip({
				samples: makeSamples(60, (index) => (index === 40 ? { dns_ok: false } : {})),
			});

			expect(
				within(probe("DNS"))
					.getByText(/failed lookup/)
					.closest("div"),
			).toHaveClass("text-muted-foreground");
		});

		it("keeps the checks label on one line and the failing check name readable", () => {
			renderStrip({
				checks: [makeCheck({ name: "shop-web-1 health", status: "unhealthy" })],
			});

			expect(screen.getByText("HTTP & TCP checks")).toHaveClass("truncate");
			expect(screen.getByText("shop-web-1 health")).toHaveAttribute("title", "shop-web-1 health");
		});
	});

	describe("HTTP and TCP checks block", () => {
		function block(): HTMLElement {
			return screen.getByRole("group", { name: "HTTP & TCP checks" });
		}

		it("summarizes the last fifteen minutes", () => {
			renderStrip();

			expect(within(block()).getByText("5 / 6")).toBeInTheDocument();
			expect(
				within(block()).getByText("Passing in the last 15 min · avg 42 ms"),
			).toBeInTheDocument();
		});

		it("keeps the ratio on one line in narrow cells", () => {
			renderStrip();

			expect(within(block()).getByText("5 / 6")).toHaveClass("whitespace-nowrap", "shrink-0");
		});

		it("names the first failing HTTP or TCP check by name", () => {
			renderStrip({
				checks: [
					makeCheck({ id: "a", name: "zeta", status: "unhealthy" }),
					makeCheck({ id: "b", name: "alpha", status: "unhealthy" }),
					makeCheck({ id: "c", name: "beta", status: "healthy" }),
					makeCheck({ id: "d", name: "aaa-paused", status: "unhealthy", enabled: false }),
					makeCheck({ id: "e", name: "aaa-process", status: "unhealthy", check_type: "process" }),
				],
			});

			const failing = within(block()).getByText("alpha");
			expect(failing).toBeInTheDocument();
			expect(within(block()).getByText("failing")).toBeInTheDocument();
			expect(within(block()).queryByText("zeta")).not.toBeInTheDocument();
			expect(within(block()).queryByText("aaa-paused")).not.toBeInTheDocument();
			expect(within(block()).queryByText("aaa-process")).not.toBeInTheDocument();
		});

		it("does not name a failing check when health checks are not known", () => {
			renderStrip({
				checks: [makeCheck({ name: "alpha", status: "unhealthy" })],
				checksKnown: false,
			});

			expect(within(block()).queryByText("alpha")).not.toBeInTheDocument();
		});

		it("says there were no results when checks exist but nothing ran lately", () => {
			renderStrip({
				server: makeServer({
					connectivity_details: { internet: { ok: true, ms: 18 } },
				}),
				checks: [makeCheck({})],
			});

			expect(within(block()).getByText("No results in the last 15 min")).toBeInTheDocument();
		});

		it("says there are no checks yet and links to add one with health.view", () => {
			renderStrip({ server: makeServer({ connectivity_details: null }), checks: [] }, [
				"health.view",
			]);

			expect(within(block()).getByText("No HTTP or TCP checks yet")).toBeInTheDocument();
			expect(within(block()).getByRole("link", { name: "Add a health check" })).toHaveAttribute(
				"href",
				"/health-checks?server=srv-1",
			);
		});

		it("does not link to health checks without health.view", () => {
			renderStrip({ server: makeServer({ connectivity_details: null }), checks: [] }, []);

			expect(within(block()).queryByRole("link")).not.toBeInTheDocument();
		});

		it("keeps two columns until there is room for four", () => {
			renderStrip();

			const grid = probe("Internet").parentElement;
			expect(grid).toHaveClass("md:grid-cols-2");
			expect(grid).not.toHaveClass("lg:grid-cols-4");
		});

		it("shows only a dash when health checks are not known", () => {
			renderStrip({
				server: makeServer({ connectivity_details: null }),
				checks: [],
				checksKnown: false,
			});

			expect(within(block()).queryByText("No HTTP or TCP checks yet")).not.toBeInTheDocument();
			expect(within(block()).getByText("—")).toBeInTheDocument();
		});
	});
});
