import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	ContainerRecord,
	HealthCheckRecord,
	ProxyInstanceRecord,
	ProxyRouteRecord,
} from "@/types/pocketbase";
import { buildRouteRows, type ResolvedUpstream, type RouteRow } from "@/lib/proxy-routes";
import { ProxyRoutesPanel } from "../proxy-routes-panel";

const NOW = new Date("2026-12-02T12:00:00.000Z");

let sequence = 0;

function nextId(prefix: string) {
	sequence += 1;
	return `${prefix}-${sequence}`;
}

function makeInstance(overrides: Partial<ProxyInstanceRecord> = {}): ProxyInstanceRecord {
	return {
		id: nextId("i"),
		server: "srv-1",
		kind: "nginx",
		source: "systemd",
		app: "nginx.service",
		version: "",
		config_path: "/etc/nginx/nginx.conf",
		admin_url: "",
		status: "healthy",
		app_state: "running",
		last_seen: new Date(NOW.getTime() - 40_000).toISOString(),
		routes_count: 0,
		...overrides,
	} as ProxyInstanceRecord;
}

function makeRoute(instance: ProxyInstanceRecord, overrides: Partial<ProxyRouteRecord> = {}) {
	return {
		id: nextId("r"),
		instance: instance.id,
		server: "srv-1",
		name: "route",
		hosts: ["shop.example.test"],
		paths: ["/"],
		upstreams: [],
		tls: true,
		middlewares: [],
		status: "healthy",
		provider: "docker",
		...overrides,
	} as ProxyRouteRecord;
}

function makeContainer(name: string, overrides: Partial<ContainerRecord> = {}): ContainerRecord {
	return {
		id: nextId("c"),
		server: "srv-1",
		name,
		status: "running",
		ports: null,
		networks: null,
		compose_service: "",
		...overrides,
	} as ContainerRecord;
}

function makeCheck(overrides: Partial<HealthCheckRecord>): HealthCheckRecord {
	return {
		id: nextId("k"),
		name: "check",
		server: "srv-1",
		container: "",
		target_type: "container",
		app_source: "systemd",
		app_name: "",
		check_type: "http",
		enabled: true,
		status: "healthy",
		consecutive_failures: 0,
		last_success_ms: 0,
		...overrides,
	} as HealthCheckRecord;
}

interface Scenario {
	instances: ProxyInstanceRecord[];
	rows: RouteRow[];
}

function scenario(
	instances: ProxyInstanceRecord[],
	routes: ProxyRouteRecord[],
	extras: { containers?: ContainerRecord[]; checks?: HealthCheckRecord[] } = {},
): Scenario {
	return {
		instances,
		rows: buildRouteRows({
			routes,
			instances,
			containers: extras.containers ?? [],
			hostApps: [],
			checks: extras.checks ?? [],
			known: { containers: true, hostApps: true, checks: true },
		}),
	};
}

function renderPanel(
	data: Scenario,
	props: Partial<React.ComponentProps<typeof ProxyRoutesPanel>> = {},
) {
	const handlers = {
		onSelectRoute: vi.fn(),
		onAddCheck: vi.fn(),
		onRetry: vi.fn(),
	};
	const view = render(
		<MemoryRouter>
			<ProxyRoutesPanel
				rows={data.rows}
				instances={data.instances}
				totalRoutes={data.rows.length}
				serverId="srv-1"
				canManageChecks
				routesFailed={false}
				partialError={false}
				{...handlers}
				{...props}
			/>
		</MemoryRouter>,
	);
	return { ...view, ...handlers };
}

function instanceList(): HTMLElement {
	return screen.getByRole("list", { name: "Proxy instances" });
}

function manyRoutes(instance: ProxyInstanceRecord, count: number): ProxyRouteRecord[] {
	return Array.from({ length: count }, (_, index) =>
		makeRoute(instance, {
			name: `route-${index}`,
			hosts: [`host-${String(index).padStart(2, "0")}.example.test`],
		}),
	);
}

describe("ProxyRoutesPanel", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(NOW);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("header", () => {
		it("counts routes by proxy kind", () => {
			const nginx = makeInstance();
			const traefik = makeInstance({ kind: "traefik", source: "docker", app: "traefik" });
			const data = scenario(
				[nginx, traefik],
				[
					makeRoute(nginx),
					makeRoute(nginx, { hosts: ["b.example.test"] }),
					makeRoute(traefik, { hosts: ["c.example.test"] }),
				],
			);
			renderPanel(data);

			expect(screen.getByRole("button", { name: /^All 3$/ })).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			expect(screen.getByRole("button", { name: /^nginx 2$/ })).toBeInTheDocument();
			expect(screen.getByRole("button", { name: /^traefik 1$/ })).toBeInTheDocument();
		});

		it("filters by kind and updates the footer", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const traefik = makeInstance({ kind: "traefik", source: "docker", app: "traefik" });
			renderPanel(
				scenario(
					[nginx, traefik],
					[
						makeRoute(nginx, { hosts: ["a.example.test"] }),
						makeRoute(traefik, { hosts: ["b.example.test"] }),
					],
				),
			);

			await user.click(screen.getByRole("button", { name: /^traefik 1$/ }));

			expect(screen.getByRole("button", { name: /^traefik 1$/ })).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			expect(screen.queryByText("a.example.test")).not.toBeInTheDocument();
			expect(screen.getByText("b.example.test")).toBeInTheDocument();
			expect(screen.getByText("1 route")).toBeInTheDocument();
		});

		it("flags a proxy kind whose instance is stopped", () => {
			const nginx = makeInstance({ app_state: "stopped" });
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			const chip = screen.getByRole("button", { name: /^nginx 1$/ });
			expect(chip.querySelector(".text-warning")).not.toBeNull();
		});

		it("searches by host, route name and upstream", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			renderPanel(
				scenario(
					[nginx],
					[
						makeRoute(nginx, { hosts: ["alpha.example.test"], upstreams: ["http://backend-a:80"] }),
						makeRoute(nginx, { hosts: ["beta.example.test"], upstreams: ["http://backend-b:80"] }),
						makeRoute(nginx, { hosts: [], name: "gamma-redirect" }),
					],
				),
			);

			const search = screen.getByRole("textbox", { name: "Filter by host or upstream" });
			await user.type(search, "backend-b");
			expect(screen.queryByText("alpha.example.test")).not.toBeInTheDocument();
			expect(screen.getByText("beta.example.test")).toBeInTheDocument();

			await user.clear(search);
			await user.type(search, "gamma");
			expect(screen.getByText("gamma-redirect")).toBeInTheDocument();
			expect(screen.queryByText("beta.example.test")).not.toBeInTheDocument();
		});

		it("lets the chip counts follow the search but not the selected kind", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const traefik = makeInstance({ kind: "traefik", source: "docker", app: "traefik" });
			renderPanel(
				scenario(
					[nginx, traefik],
					[
						makeRoute(nginx, { hosts: ["match-1.example.test"] }),
						makeRoute(nginx, { hosts: ["other.example.test"] }),
						makeRoute(traefik, { hosts: ["match-2.example.test"] }),
					],
				),
			);

			await user.type(screen.getByRole("textbox", { name: "Filter by host or upstream" }), "match");

			expect(screen.getByRole("button", { name: /^All 2$/ })).toBeInTheDocument();
			expect(screen.getByRole("button", { name: /^nginx 1$/ })).toBeInTheDocument();
			expect(screen.getByRole("button", { name: /^traefik 1$/ })).toBeInTheDocument();
		});

		it("clears the selected kind together with the search", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const traefik = makeInstance({ kind: "traefik", source: "docker", app: "traefik" });
			renderPanel(
				scenario(
					[nginx, traefik],
					[
						makeRoute(nginx, { hosts: ["a.example.test"] }),
						makeRoute(traefik, { hosts: ["b.example.test"] }),
					],
				),
			);

			await user.click(screen.getByRole("button", { name: /^traefik 1$/ }));
			await user.type(
				screen.getByRole("textbox", { name: "Filter by host or upstream" }),
				"a.exam",
			);
			expect(screen.getByText('No routes match "a.exam"')).toBeInTheDocument();
			await user.click(screen.getByRole("button", { name: "Clear filter" }));

			expect(screen.getByRole("button", { name: /^All 2$/ })).toHaveAttribute(
				"aria-pressed",
				"true",
			);
			expect(screen.getByText("a.example.test")).toBeInTheDocument();
		});

		it("explains an empty search and clears the filter", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			await user.type(
				screen.getByRole("textbox", { name: "Filter by host or upstream" }),
				"nothing-here",
			);

			expect(screen.getByText('No routes match "nothing-here"')).toBeInTheDocument();
			await user.click(screen.getByRole("button", { name: "Clear filter" }));
			expect(screen.getByText("shop.example.test")).toBeInTheDocument();
			expect(screen.getByRole("textbox", { name: "Filter by host or upstream" })).toHaveValue("");
		});
	});

	describe("instances", () => {
		it("describes a docker instance", () => {
			const traefik = makeInstance({
				kind: "traefik",
				source: "docker",
				app: "traefik",
				version: "3.2.1",
				admin_url: "http://127.0.0.1:8080",
				routes_count: 19,
			});
			renderPanel(scenario([traefik], [makeRoute(traefik)]));

			expect(screen.getByText("traefik 3.2.1")).toBeInTheDocument();
			expect(
				screen.getByText("· container traefik · API 127.0.0.1:8080 · 19 routes · seen 40s ago"),
			).toBeInTheDocument();
		});

		it("describes a systemd instance without a version or admin URL", () => {
			const nginx = makeInstance({ routes_count: 1 });
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			expect(within(instanceList()).getByText("nginx")).toBeInTheDocument();
			expect(
				screen.getByText("· service nginx.service · 1 route · seen 40s ago"),
			).toBeInTheDocument();
		});

		it("describes a process instance", () => {
			const proxy = makeInstance({
				source: "process",
				app: "caddy",
				kind: "caddy",
				routes_count: 2,
			});
			renderPanel(scenario([proxy], [makeRoute(proxy)]));

			expect(screen.getByText("· process caddy · 2 routes · seen 40s ago")).toBeInTheDocument();
		});

		it("warns when the proxy app is stopped and keeps the config path", () => {
			const nginx = makeInstance({ app_state: "stopped", routes_count: 4 });
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			expect(screen.getByText("nginx.service is stopped")).toBeInTheDocument();
			expect(
				screen.getByText("· /etc/nginx/nginx.conf · 4 routes still in config"),
			).toBeInTheDocument();
		});

		it("adds the service suffix to a stopped systemd unit that lacks it", () => {
			const nginx = makeInstance({ app: "nginx", app_state: "stopped" });
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			expect(screen.getByText("nginx.service is stopped")).toBeInTheDocument();
		});

		it("warns about unreachable upstreams on a running but degraded instance", () => {
			const nginx = makeInstance({ status: "degraded", routes_count: 3 });
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			expect(screen.getByText("Some upstreams aren't reachable")).toBeInTheDocument();
			expect(screen.queryByText(/is stopped/)).not.toBeInTheDocument();
		});

		it("keeps listing instances when there are no routes yet", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], []));

			expect(screen.getByText("No routes yet")).toBeInTheDocument();
			expect(within(instanceList()).getByText("nginx")).toBeInTheDocument();
		});
	});

	describe("table", () => {
		it("renders a semantic table with the five columns", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			const table = screen.getByRole("table", { name: "Proxy routes" });
			for (const name of ["Route", "Upstream", "TLS", "Check", "Status"]) {
				expect(within(table).getByRole("columnheader", { name })).toBeInTheDocument();
			}
			expect(within(table).getAllByRole("row")).toHaveLength(2);
		});

		it("positions the scroll container so the hidden actions header cannot escape its clip", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], [makeRoute(nginx)]));

			const table = screen.getByRole("table", { name: "Proxy routes" });
			const scroller = table.parentElement;
			expect(scroller).toHaveClass("overflow-x-auto", "relative");
			expect(within(table).getByText("Actions")).toHaveClass("sr-only");
		});

		it("shows host, path, middleware count and extra hosts", () => {
			const nginx = makeInstance();
			renderPanel(
				scenario(
					[nginx],
					[
						makeRoute(nginx, {
							hosts: ["a.example.test", "b.example.test", "c.example.test"],
							paths: ["/v2"],
							middlewares: ["auth", "rate"],
						}),
					],
				),
			);

			expect(
				screen.getByRole("button", { name: "Open details for a.example.test" }),
			).toBeInTheDocument();
			expect(screen.getByText("+2 hosts · /v2")).toHaveClass("font-mono");
			expect(screen.queryByText("/v2 · 2 middlewares")).not.toBeInTheDocument();
		});

		it("says where an nginx route comes from", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], [makeRoute(nginx, { provider: "nginx", paths: ["/v1"] })]));

			expect(screen.getByText("/v1 · from nginx")).toBeInTheDocument();
		});

		it("falls back to the route name when there is no host", () => {
			const nginx = makeInstance();
			renderPanel(
				scenario(
					[nginx],
					[makeRoute(nginx, { hosts: null, name: "redirect-all", middlewares: ["r"] })],
				),
			);

			expect(
				screen.getByRole("button", { name: "Open details for redirect-all" }),
			).toBeInTheDocument();
			expect(screen.getByText("no host rule · 1 middleware")).toBeInTheDocument();
		});

		it("shows resolved, extra and raw upstreams", () => {
			const nginx = makeInstance();
			const web = makeContainer("shop-web-1");
			renderPanel(
				scenario(
					[nginx],
					[
						makeRoute(nginx, {
							hosts: ["a.example.test"],
							upstreams: ["shop-web-1:80, shop-web-2:80"],
						}),
						makeRoute(nginx, { hosts: ["b.example.test"], upstreams: ["10.9.9.9:8080"] }),
						makeRoute(nginx, { hosts: ["c.example.test"], upstreams: [] }),
					],
					{ containers: [web] },
				),
			);

			const rows = screen.getAllByRole("row").slice(1);
			expect(within(rows[0] as HTMLElement).getByText("shop-web-1")).not.toHaveClass("font-mono");
			expect(within(rows[0] as HTMLElement).getByText("+1")).toHaveClass("font-mono");
			expect(within(rows[1] as HTMLElement).getByText("10.9.9.9:8080")).toHaveClass("font-mono");
			expect(within(rows[2] as HTMLElement).getAllByText("—").length).toBeGreaterThan(0);
		});

		it("shows TLS or HTTP", () => {
			const nginx = makeInstance();
			renderPanel(
				scenario(
					[nginx],
					[
						makeRoute(nginx, { hosts: ["a.example.test"], tls: true }),
						makeRoute(nginx, { hosts: ["b.example.test"], tls: false }),
					],
				),
			);

			const rows = screen.getAllByRole("row").slice(1);
			expect(within(rows[0] as HTMLElement).getByText("TLS")).toBeInTheDocument();
			expect(within(rows[1] as HTMLElement).getByText("HTTP")).toBeInTheDocument();
		});

		it("shows the derived status and the check of each route", () => {
			const nginx = makeInstance();
			const stopped = makeInstance({ app: "relay.service", app_state: "stopped" });
			const web = makeContainer("shop-web-1");
			const data = scenario(
				[nginx, stopped],
				[
					makeRoute(nginx, { hosts: ["fail.example.test"], upstreams: ["shop-web-1:80"] }),
					makeRoute(stopped, { hosts: ["stopped.example.test"], upstreams: ["10.0.0.1:80"] }),
				],
				{
					containers: [web],
					checks: [
						makeCheck({
							container: web.id,
							status: "unhealthy",
							consecutive_failures: 3,
						}),
					],
				},
			);
			renderPanel(data);

			const rows = screen.getAllByRole("row").slice(1);
			expect(within(rows[0] as HTMLElement).getByText("Failing · 3×")).toBeInTheDocument();
			expect(within(rows[0] as HTMLElement).getByText("Active")).toBeInTheDocument();
			expect(within(rows[1] as HTMLElement).getByText("App stopped")).toBeInTheDocument();
		});

		it("shows a passing check with its response time", () => {
			const nginx = makeInstance();
			const web = makeContainer("shop-web-1");
			renderPanel(
				scenario([nginx], [makeRoute(nginx, { upstreams: ["shop-web-1:80"] })], {
					containers: [web],
					checks: [makeCheck({ container: web.id, last_success_ms: 38 })],
				}),
			);

			expect(screen.getByText("Passing · 38 ms")).toBeInTheDocument();
		});

		it("orders problems first", () => {
			const nginx = makeInstance();
			const web = makeContainer("shop-web-1");
			const failing = makeRoute(nginx, {
				hosts: ["zzz.example.test"],
				upstreams: ["shop-web-1:80"],
			});
			const active = makeRoute(nginx, { hosts: ["aaa.example.test"] });
			const degraded = makeRoute(nginx, { hosts: ["mmm.example.test"], status: "degraded" });
			renderPanel(
				scenario([nginx], [active, degraded, failing], {
					containers: [web],
					checks: [makeCheck({ container: web.id, status: "unhealthy", consecutive_failures: 2 })],
				}),
			);

			const labels = screen
				.getAllByRole("row")
				.slice(1)
				.map((row) => within(row).getAllByRole("button")[0]?.getAttribute("aria-label"));
			expect(labels).toEqual([
				"Open details for zzz.example.test",
				"Open details for mmm.example.test",
				"Open details for aaa.example.test",
			]);
		});
	});

	describe("check column", () => {
		function oneRoute(canManageChecks: boolean, checksKnown = true) {
			const nginx = makeInstance();
			const web = makeContainer("shop-web-1");
			const data = {
				instances: [nginx],
				rows: buildRouteRows({
					routes: [makeRoute(nginx, { upstreams: ["shop-web-1:80"] })],
					instances: [nginx],
					containers: [web],
					hostApps: [],
					checks: [],
					known: { containers: true, hostApps: true, checks: checksKnown },
				}),
			};
			return { web, ...renderPanel(data, { canManageChecks }) };
		}

		it("offers Add check with health.manage and hands over the resolved upstream", async () => {
			const user = userEvent.setup();
			const { onAddCheck, web } = oneRoute(true);

			await user.click(screen.getByRole("button", { name: "Add check" }));

			expect(onAddCheck).toHaveBeenCalledTimes(1);
			const target = onAddCheck.mock.calls[0]?.[0] as ResolvedUpstream;
			expect(target.kind).toBe("container");
			expect(target.container?.id).toBe(web.id);
		});

		it("says there is no check without health.manage", () => {
			oneRoute(false);

			expect(screen.queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
			expect(screen.getByText("No check")).toBeInTheDocument();
		});

		it("shows a dash and no Add check when health checks are not known", () => {
			oneRoute(true, false);

			expect(screen.queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
			expect(screen.queryByText("No check")).not.toBeInTheDocument();
			expect(screen.getByTitle("Health checks unavailable")).toBeInTheDocument();
		});

		it("does not open the route when Add check is clicked", async () => {
			const user = userEvent.setup();
			const { onSelectRoute } = oneRoute(true);

			await user.click(screen.getByRole("button", { name: "Add check" }));

			expect(onSelectRoute).not.toHaveBeenCalled();
		});
	});

	describe("opening a route", () => {
		function twoRoutes() {
			const nginx = makeInstance();
			return scenario(
				[nginx],
				[
					makeRoute(nginx, { hosts: ["a.example.test"] }),
					makeRoute(nginx, { hosts: ["b.example.test"] }),
				],
			);
		}

		it("opens from the keyboard on the route button", async () => {
			const user = userEvent.setup();
			const data = twoRoutes();
			const { onSelectRoute } = renderPanel(data);

			const first = screen.getByRole("button", { name: "Open details for a.example.test" });
			first.focus();
			expect(first).toHaveFocus();
			await user.keyboard("{Enter}");

			expect(onSelectRoute).toHaveBeenCalledTimes(1);
			expect(onSelectRoute.mock.calls[0]?.[0]).toBe(data.rows[0]?.key);
			expect(onSelectRoute.mock.calls[0]?.[1]).toBe(first);
		});

		it("opens when the empty area of the row is clicked", async () => {
			const user = userEvent.setup();
			const data = twoRoutes();
			const { onSelectRoute } = renderPanel(data);

			const row = screen.getAllByRole("row")[2] as HTMLElement;
			await user.click(within(row).getByText("TLS"));

			expect(onSelectRoute).toHaveBeenCalledTimes(1);
			expect(onSelectRoute.mock.calls[0]?.[0]).toBe(data.rows[1]?.key);
		});

		it("calls once when the route button itself is clicked", async () => {
			const user = userEvent.setup();
			const { onSelectRoute } = renderPanel(twoRoutes());

			await user.click(screen.getByRole("button", { name: "Open details for a.example.test" }));

			expect(onSelectRoute).toHaveBeenCalledTimes(1);
		});
	});

	describe("row actions", () => {
		it("links to the site in a new tab when the host is valid", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], [makeRoute(nginx, { hosts: ["shop.example.test"] })]));

			const link = screen.getByRole("link", { name: "Open shop.example.test" });
			expect(link).toHaveAttribute("href", "https://shop.example.test/");
			expect(link).toHaveAttribute("target", "_blank");
			expect(link).toHaveAttribute("rel", "noopener noreferrer");
		});

		it("does not link to a wildcard host", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], [makeRoute(nginx, { hosts: ["*.example.test"] })]));

			expect(screen.queryByRole("link")).not.toBeInTheDocument();
		});

		it("does not open the route when the site link is clicked", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const { onSelectRoute } = renderPanel(scenario([nginx], [makeRoute(nginx)]));

			await user.click(screen.getByRole("link", { name: "Open shop.example.test" }));

			expect(onSelectRoute).not.toHaveBeenCalled();
		});

		it("opens the actions menu with View details and Open site", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const data = scenario([nginx], [makeRoute(nginx)]);
			const { onSelectRoute } = renderPanel(data);

			await user.click(screen.getByRole("button", { name: "Route actions for shop.example.test" }));
			expect(screen.getByRole("menuitem", { name: "Open site" })).toBeInTheDocument();
			await user.click(screen.getByRole("menuitem", { name: "View details" }));

			expect(onSelectRoute).toHaveBeenCalledTimes(1);
			expect(onSelectRoute.mock.calls[0]?.[0]).toBe(data.rows[0]?.key);
		});

		it("does not open the route when the menu body itself is clicked", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const { onSelectRoute } = renderPanel(scenario([nginx], [makeRoute(nginx)]));

			await user.click(screen.getByRole("button", { name: "Route actions for shop.example.test" }));
			await user.click(screen.getByRole("menu"));

			expect(onSelectRoute).not.toHaveBeenCalled();
		});

		it("disables Open site in the menu for a route without a valid host", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			renderPanel(scenario([nginx], [makeRoute(nginx, { hosts: null, name: "redirect-all" })]));

			await user.click(screen.getByRole("button", { name: "Route actions for redirect-all" }));

			expect(screen.getByRole("menuitem", { name: "Open site" })).toHaveAttribute(
				"aria-disabled",
				"true",
			);
		});

		it("offers Add check in the menu only when it applies", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const web = makeContainer("shop-web-1");
			const { onAddCheck } = renderPanel(
				scenario([nginx], [makeRoute(nginx, { upstreams: ["shop-web-1:80"] })], {
					containers: [web],
				}),
			);

			await user.click(screen.getByRole("button", { name: "Route actions for shop.example.test" }));
			await user.click(screen.getByRole("menuitem", { name: "Add check" }));

			expect(onAddCheck).toHaveBeenCalledTimes(1);
		});

		it("hides Add check from the menu without permission", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const web = makeContainer("shop-web-1");
			renderPanel(
				scenario([nginx], [makeRoute(nginx, { upstreams: ["shop-web-1:80"] })], {
					containers: [web],
				}),
				{ canManageChecks: false },
			);

			await user.click(screen.getByRole("button", { name: "Route actions for shop.example.test" }));

			expect(screen.queryByRole("menuitem", { name: "Add check" })).not.toBeInTheDocument();
		});
	});

	describe("footer", () => {
		it("shows eleven rows and expands with Show all", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			renderPanel(scenario([nginx], manyRoutes(nginx, 23)));

			expect(screen.getAllByRole("row")).toHaveLength(12);
			expect(screen.getByText("Showing 11 of 23 · problems first")).toBeInTheDocument();

			await user.click(screen.getByRole("button", { name: "Show all 23" }));

			expect(screen.getAllByRole("row")).toHaveLength(24);
			expect(screen.getByText("23 routes")).toBeInTheDocument();
			expect(screen.queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
		});

		it("counts the searched result in the footer", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			renderPanel(scenario([nginx], manyRoutes(nginx, 30)));

			await user.type(
				screen.getByRole("textbox", { name: "Filter by host or upstream" }),
				"host-2",
			);

			expect(screen.getByText("10 routes")).toBeInTheDocument();
			expect(screen.getAllByRole("row")).toHaveLength(11);
		});

		it("counts the kind filter in the footer and keeps the cut", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const traefik = makeInstance({ kind: "traefik", source: "docker", app: "traefik" });
			renderPanel(
				scenario(
					[nginx, traefik],
					[
						...manyRoutes(nginx, 20),
						...Array.from({ length: 14 }, (_, index) =>
							makeRoute(traefik, { hosts: [`t-${String(index).padStart(2, "0")}.example.test`] }),
						),
					],
				),
			);

			await user.click(screen.getByRole("button", { name: /^traefik 14$/ }));

			expect(screen.getByText("Showing 11 of 14 · problems first")).toBeInTheDocument();
			expect(screen.getByRole("button", { name: "Show all 14" })).toBeInTheDocument();
		});

		it("notes when the server holds more routes than were loaded", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], manyRoutes(nginx, 3)), { totalRoutes: 140 });

			expect(screen.getByText(/Showing the first 3 of 140 routes\./)).toBeInTheDocument();
			expect(screen.getByRole("link", { name: "Open Proxies" })).toHaveAttribute(
				"href",
				"/servers/srv-1/proxies",
			);
		});

		it("does not add the truncation note when everything was loaded", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], manyRoutes(nginx, 3)));

			expect(screen.queryByText(/Open Proxies for the full list/)).not.toBeInTheDocument();
		});
	});

	describe("fidelity to the frame", () => {
		function oneRouteScenario() {
			const nginx = makeInstance({ routes_count: 1 });
			return { nginx, data: scenario([nginx], [makeRoute(nginx)]) };
		}

		it("offers no check on a disabled route", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const web = makeContainer("api-admin-1", { status: "exited" });
			const nginx = makeInstance();
			renderPanel(
				scenario([nginx], [makeRoute(nginx, { upstreams: ["api-admin-1:80"] })], {
					containers: [web],
				}),
			);

			expect(screen.getByText("Disabled")).toBeInTheDocument();
			expect(screen.queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
			expect(screen.queryByText("No check")).not.toBeInTheDocument();

			await user.click(screen.getByRole("button", { name: "Route actions for shop.example.test" }));
			expect(screen.getByRole("menuitem", { name: "View details" })).toBeInTheDocument();
			expect(screen.queryByRole("menuitem", { name: "Add check" })).not.toBeInTheDocument();
		});

		it("moves focus to the first route that Show all reveals", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const nginx = makeInstance();
			renderPanel(scenario([nginx], manyRoutes(nginx, 13)));

			await user.click(screen.getByRole("button", { name: "Show all 13" }));

			expect(
				screen.getByRole("button", { name: "Open details for host-11.example.test" }),
			).toHaveFocus();
		});

		it("keeps the full text of a cut cell reachable", () => {
			const nginx = makeInstance();
			renderPanel(
				scenario(
					[nginx],
					[makeRoute(nginx, { upstreams: ["http://10.30.0.7:8080"], provider: "nginx" })],
				),
			);

			expect(screen.getByText("http://10.30.0.7:8080")).toHaveAttribute(
				"title",
				"http://10.30.0.7:8080",
			);
			expect(
				screen.getByRole("button", { name: "Open details for shop.example.test" }),
			).toHaveAttribute("title", "shop.example.test");
			expect(screen.getByText("/ · from nginx")).toHaveAttribute("title", "/ · from nginx");
		});

		it("keeps keyboard focus clear of the pinned column", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			expect(screen.getByRole("table", { name: "Proxy routes" }).parentElement).toHaveClass(
				"scroll-pl-[168px]",
			);
		});

		it("keeps the segments on their own line on a phone", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			const segments = screen.getByRole("button", { name: /^All 1$/ }).parentElement;
			expect(segments?.parentElement).toHaveClass("max-sm:w-full");
		});

		it("gives the filter its own line on a phone", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			const field = screen.getByRole("textbox", { name: "Filter by host or upstream" });
			expect(field.closest("label")).toHaveClass("w-full", "sm:w-[224px]");
		});

		it("writes one extra host in the sub line", () => {
			const nginx = makeInstance();
			renderPanel(
				scenario([nginx], [makeRoute(nginx, { hosts: ["a.example.test", "b.example.test"] })]),
			);

			expect(screen.getByText("+1 host · /")).toBeInTheDocument();
		});

		it("fills the pressed segment and sets its count in mono", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			const pressed = screen.getByRole("button", { name: "All 1" });
			expect(pressed).toHaveClass("bg-secondary");
			expect(within(pressed).getByText("1")).toHaveClass("font-mono", "text-subtle");
		});

		it("highlights the row under the pointer", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			expect(screen.getAllByRole("row")[1]).toHaveClass("hover:bg-secondary");
		});

		it("keeps the Route column in view while the table scrolls sideways", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			expect(screen.getByRole("columnheader", { name: "Route" })).toHaveClass("sticky", "left-0");
			const row = screen.getAllByRole("row")[1] as HTMLElement;
			expect(within(row).getAllByRole("cell")[0]).toHaveClass(
				"sticky",
				"left-0",
				"bg-card",
				"group-hover:bg-secondary",
			);
		});

		it("reveals the row actions on focus and on touch screens", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			for (const action of [
				screen.getByRole("link", { name: "Open shop.example.test" }),
				screen.getByRole("button", { name: "Route actions for shop.example.test" }),
			]) {
				expect(action).toHaveClass(
					"group-focus-within:opacity-100",
					"focus-visible:opacity-100",
					"[@media(hover:none)]:opacity-100",
				);
			}
		});

		it("wraps the instance facts instead of cutting them", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			const line = within(instanceList()).getByRole("listitem");
			expect(line).toHaveClass("flex-wrap");
			expect(line.querySelector(".truncate")).toBeNull();
		});

		it("keeps the instance line mounted when a report recreates its record", () => {
			const { nginx, data } = oneRouteScenario();
			const view = renderPanel(data);
			const before = within(instanceList()).getByRole("listitem");

			view.rerender(
				<MemoryRouter>
					<ProxyRoutesPanel
						rows={data.rows}
						instances={[{ ...nginx, id: "recreated" }]}
						totalRoutes={data.rows.length}
						serverId="srv-1"
						canManageChecks
						routesFailed={false}
						partialError={false}
						onSelectRoute={view.onSelectRoute}
						onAddCheck={view.onAddCheck}
						onRetry={view.onRetry}
					/>
				</MemoryRouter>,
			);

			expect(within(instanceList()).getByRole("listitem")).toBe(before);
		});

		it("tints each icon like the frame", () => {
			const stopped = makeInstance({ app_state: "stopped" });
			const web = makeContainer("api-admin-1", { status: "exited" });
			const nginx = makeInstance({ app: "other.service" });
			const { container } = renderPanel(
				scenario([nginx, stopped], [makeRoute(nginx, { upstreams: ["api-admin-1:80"] })], {
					containers: [web],
				}),
			);
			const icon = (name: string) => container.querySelector(`svg.lucide-${name}`);

			expect(screen.getByText("Disabled").querySelector("svg")).toHaveClass("text-warning");
			expect(icon("box")).toHaveClass("text-subtle");
			expect(icon("cog")).toHaveClass("text-subtle");
			expect(icon("search")).toHaveClass("text-subtle");
			expect(screen.getByRole("link", { name: "Open shop.example.test" })).toHaveClass(
				"text-foreground",
			);
			expect(
				screen.getByRole("button", { name: "Route actions for shop.example.test" }),
			).toHaveClass("text-subtle");
		});

		it("fits the table in a 698 px panel", () => {
			const { data } = oneRouteScenario();
			renderPanel(data);

			expect(screen.getByRole("table", { name: "Proxy routes" })).toHaveClass("min-w-[694px]");
		});

		it("hands Add check the button that opens the route, to give focus back to", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const web = makeContainer("shop-web-1");
			const { onAddCheck } = renderPanel(
				scenario([nginx], [makeRoute(nginx, { upstreams: ["shop-web-1:80"] })], {
					containers: [web],
				}),
			);
			const route = screen.getByRole("button", { name: "Open details for shop.example.test" });

			await user.click(screen.getByRole("button", { name: "Add check" }));
			await user.click(screen.getByRole("button", { name: "Route actions for shop.example.test" }));
			await user.click(screen.getByRole("menuitem", { name: "Add check" }));

			expect(onAddCheck.mock.calls.map((call) => call[1])).toEqual([route, route]);
		});

		it("leaves the segment counts out when the routes could not be read", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], []), { partialError: true, routesFailed: true });

			expect(screen.getByRole("button", { name: "All" })).toBeInTheDocument();
			expect(screen.getByRole("button", { name: "nginx" })).toBeInTheDocument();
		});
	});

	describe("partial failure", () => {
		it("shows a retryable banner above the table", async () => {
			const user = userEvent.setup();
			const nginx = makeInstance();
			const { onRetry } = renderPanel(scenario([nginx], [makeRoute(nginx)]), {
				partialError: true,
			});

			expect(screen.getByText("Some proxy data couldn't be loaded")).toBeInTheDocument();
			await user.click(screen.getByRole("button", { name: "Retry" }));
			expect(onRetry).toHaveBeenCalledTimes(1);
		});

		it("explains missing routes when only the routes failed", () => {
			const nginx = makeInstance();
			renderPanel(scenario([nginx], []), { partialError: true, routesFailed: true });

			expect(screen.queryByText("No routes yet")).not.toBeInTheDocument();
			expect(screen.getByText("Couldn't load the routes of these proxies")).toBeInTheDocument();
			expect(within(instanceList()).getByText("nginx")).toBeInTheDocument();
		});
	});
});
