import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { OverviewCounts, OverviewSourceState, UpNextItem } from "@/lib/overview";
import type { ServerRecord } from "@/types/pocketbase";
import { OverviewStats } from "../overview-stats";

const NEXT: UpNextItem = {
	id: "policy-1",
	kind: "backup",
	title: "data backup",
	meta: "",
	at: new Date("2026-11-30T13:48:00Z"),
	clock: "10:48",
	eta: "1h 48m",
};

function counts(overrides: Partial<OverviewCounts> = {}): OverviewCounts {
	return {
		servers: { total: 5, online: 5, notOnline: [], capped: false },
		containers: { total: 491, running: 482, stopped: 9, byServer: {} },
		alerts: { firing: 0, servers: 0, unresolved: 0, capped: false },
		backups: { total: 13, succeeded: 12, failed: 1, capped: false, next: NEXT },
		...overrides,
	};
}

const LOADED: OverviewSourceState = { pending: false, error: false };

function sources(overrides: Record<string, OverviewSourceState> = {}) {
	return {
		servers: LOADED,
		containers: LOADED,
		alerts: LOADED,
		backups: LOADED,
		...overrides,
	};
}

describe("OverviewStats", () => {
	it("renders the KPI values and metas", () => {
		render(<OverviewStats counts={counts()} sources={sources()} staleAt={null} range="24h" />);

		expect(screen.getByText("5/5")).toBeInTheDocument();
		expect(screen.getByText("482 running · 9 stopped")).toBeInTheDocument();
		expect(screen.getByText("All clear")).toBeInTheDocument();
		expect(screen.getByText("12/13")).toBeInTheDocument();
		expect(screen.getByText("1 failed · next run in 1h 48m")).toBeInTheDocument();
		expect(screen.getByText("Backups · 24h")).toBeInTheDocument();
	});

	it("marks the offline server", () => {
		const offline = {
			id: "s2",
			name: "alpha",
			status: "offline",
			last_seen: new Date(2026, 10, 30, 14, 2).toISOString(),
		} as ServerRecord;

		render(
			<OverviewStats
				counts={counts({
					servers: { total: 5, online: 4, notOnline: [offline], capped: false },
				})}
				sources={sources()}
				staleAt={null}
				range="24h"
			/>,
		);

		expect(screen.getByText("4/5")).toBeInTheDocument();
		expect(screen.getByText("alpha offline since 14:02")).toBeInTheDocument();
	});

	it("shows the source error and the pending skeleton", () => {
		const { container } = render(
			<OverviewStats
				counts={counts()}
				sources={sources({
					alerts: { pending: false, error: true },
					containers: { pending: true, error: false },
				})}
				staleAt={null}
				range="24h"
			/>,
		);

		expect(screen.getByText("Couldn't load")).toBeInTheDocument();
		expect(screen.getByText("5/5")).toBeInTheDocument();
		expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
	});

	it("shows the as-of meta when stale", () => {
		render(
			<OverviewStats
				counts={counts()}
				sources={sources()}
				staleAt={new Date(2026, 10, 30, 14, 1).getTime()}
				range="24h"
			/>,
		);

		expect(screen.getAllByText("as of 14:01")).toHaveLength(4);
	});

	it("declares the capped sources", () => {
		render(
			<OverviewStats
				counts={counts({
					servers: { total: 500, online: 482, notOnline: [], capped: true },
					alerts: { firing: 200, servers: 2, unresolved: 0, capped: true },
					backups: { total: 200, succeeded: 190, failed: 10, capped: true, next: NEXT },
				})}
				sources={sources()}
				staleAt={null}
				range="24h"
			/>,
		);

		expect(screen.getByText("482/500+")).toBeInTheDocument();
		expect(screen.getByText("200+")).toBeInTheDocument();
		expect(screen.getByText("190/200+")).toBeInTheDocument();
	});
});
