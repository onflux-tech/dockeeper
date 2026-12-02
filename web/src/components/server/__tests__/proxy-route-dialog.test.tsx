import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type {
	ContainerRecord,
	HealthCheckRecord,
	HostAppRecord,
	ProxyInstanceRecord,
	ProxyRouteRecord,
} from "@/types/pocketbase";
import { buildRouteRows, type ResolvedUpstream, type RouteRow } from "@/lib/proxy-routes";
import { ProxyRouteDialog } from "../proxy-route-dialog";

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
		kind: "traefik",
		source: "docker",
		app: "traefik",
		version: "3.2.1",
		config_path: "",
		admin_url: "",
		status: "healthy",
		app_state: "running",
		last_seen: new Date(NOW.getTime() - 40_000).toISOString(),
		...overrides,
	} as ProxyInstanceRecord;
}

function makeRoute(
	instance: ProxyInstanceRecord,
	overrides: Partial<ProxyRouteRecord> = {},
): ProxyRouteRecord {
	return {
		id: nextId("r"),
		instance: instance.id,
		server: "srv-1",
		name: "shop",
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

function makeContainer(name: string): ContainerRecord {
	return {
		id: nextId("c"),
		server: "srv-1",
		name,
		status: "running",
		ports: null,
		networks: null,
		compose_service: "",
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
		method: "GET",
		url_path: "/health",
		expected_status: 200,
		host: "127.0.0.1",
		port: 80,
		enabled: true,
		status: "healthy",
		consecutive_failures: 0,
		last_success_ms: 0,
		last_status_code: 0,
		last_check_at: new Date(NOW.getTime() - 240_000).toISOString(),
		...overrides,
	} as HealthCheckRecord;
}

function makeRow(
	routeOverrides: Partial<ProxyRouteRecord> = {},
	instanceOverrides: Partial<ProxyInstanceRecord> = {},
	extras: {
		containers?: ContainerRecord[];
		checks?: HealthCheckRecord[];
		checksKnown?: boolean;
		hostApps?: HostAppRecord[];
	} = {},
): RouteRow {
	const instance = makeInstance(instanceOverrides);
	const [row] = buildRouteRows({
		routes: [makeRoute(instance, routeOverrides)],
		instances: [instance],
		containers: extras.containers ?? [],
		hostApps: extras.hostApps ?? [],
		checks: extras.checks ?? [],
		known: { containers: true, hostApps: true, checks: extras.checksKnown ?? true },
	});
	if (!row) throw new Error("row not built");
	return row;
}

interface Handlers {
	onClose: Mock<() => void>;
	onAddCheck: Mock<(target: ResolvedUpstream) => void>;
}

function renderDialog(
	row: RouteRow | undefined,
	props: Partial<React.ComponentProps<typeof ProxyRouteDialog>> = {},
): Handlers & ReturnType<typeof render> {
	const handlers: Handlers = {
		onClose: vi.fn<() => void>(),
		onAddCheck: vi.fn<(target: ResolvedUpstream) => void>(),
	};
	const view = render(
		<MemoryRouter>
			<ProxyRouteDialog
				row={row}
				stale={false}
				serverId="srv-1"
				serverName="Edge"
				canViewChecks
				canManageChecks
				returnFocusTo={() => null}
				{...handlers}
				{...props}
			/>
		</MemoryRouter>,
	);
	return { ...view, ...handlers };
}

function dialog(): HTMLElement {
	return screen.getByRole("dialog");
}

describe("ProxyRouteDialog", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(NOW);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("renders nothing without a row", () => {
		renderDialog(undefined);
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	describe("facts", () => {
		it("shows the header, pills and the 2x2 facts of a docker route", () => {
			const web = [makeContainer("shop-web-1"), makeContainer("shop-web-2")];
			renderDialog(
				makeRow(
					{
						upstreams: ["shop-web-1:80, shop-web-2:80"],
						middlewares: ["redirect-https", "rate-limit"],
						paths: ["/", "/api"],
					},
					{},
					{ containers: web },
				),
			);

			const view = within(dialog());
			expect(view.getByRole("heading", { name: "shop.example.test" })).toBeInTheDocument();
			expect(view.getByText("traefik 3.2.1 · Edge · seen 40s ago")).toBeInTheDocument();
			expect(view.getByText("Active")).toBeInTheDocument();
			expect(view.getByText("TLS")).toBeInTheDocument();
			expect(view.getByText("docker")).toBeInTheDocument();
			expect(view.getByText("Host")).toBeInTheDocument();
			expect(view.getByText("/, /api")).toBeInTheDocument();
			expect(view.getByText("shop-web-1, shop-web-2")).toBeInTheDocument();
			expect(view.getByText("redirect-https")).toBeInTheDocument();
			expect(view.getByText("rate-limit")).toBeInTheDocument();
		});

		it("shows HTTP for a route without TLS and leaves the version out when unknown", () => {
			renderDialog(makeRow({ tls: false }, { version: "" }));

			const view = within(dialog());
			expect(view.getByText("HTTP")).toBeInTheDocument();
			expect(view.getByText("traefik · Edge · seen 40s ago")).toBeInTheDocument();
		});

		it("uses the route name and says every host when there is no host rule", () => {
			renderDialog(makeRow({ hosts: null, name: "redirect-all", provider: "docker" }));

			const view = within(dialog());
			expect(view.getByRole("heading", { name: "redirect-all" })).toBeInTheDocument();
			expect(view.getByText("No host rule · every host")).toBeInTheDocument();
			expect(view.queryByText("Open site")).not.toBeInTheDocument();
		});

		it("shows a dash for the upstreams of a route without any", () => {
			renderDialog(makeRow({ upstreams: null }));
			expect(within(dialog()).getAllByText("—").length).toBeGreaterThan(0);
		});

		it("falls back to the config path when the route has no middlewares", () => {
			renderDialog(
				makeRow(
					{ provider: "nginx", middlewares: null },
					{
						kind: "nginx",
						source: "systemd",
						app: "nginx.service",
						config_path: "/etc/nginx/nginx.conf",
					},
				),
			);

			const view = within(dialog());
			expect(view.getByText("Config")).toBeInTheDocument();
			expect(view.getByText("/etc/nginx/nginx.conf")).toBeInTheDocument();
			expect(view.queryByText("Middlewares")).not.toBeInTheDocument();
		});

		it("keeps an empty middlewares cell when there is no config path either", () => {
			renderDialog(makeRow({ middlewares: [] }, { config_path: "" }));

			const view = within(dialog());
			expect(view.getByText("Middlewares")).toBeInTheDocument();
			expect(view.queryByText("Config")).not.toBeInTheDocument();
		});
	});

	describe("banners", () => {
		it("explains a stopped proxy with the config path", () => {
			renderDialog(
				makeRow(
					{ provider: "nginx", status: "unknown" },
					{
						kind: "nginx",
						source: "systemd",
						app: "nginx.service",
						app_state: "stopped",
						config_path: "/etc/nginx/nginx.conf",
					},
				),
			);

			const view = within(dialog());
			expect(view.getAllByText("App stopped").length).toBeGreaterThan(0);
			expect(
				view.getByText(
					"nginx.service is stopped. The route is still in /etc/nginx/nginx.conf, and nothing answers it.",
				),
			).toBeInTheDocument();
		});

		it("explains a stopped proxy without a config path", () => {
			renderDialog(
				makeRow(
					{},
					{ kind: "nginx", source: "systemd", app: "nginx", app_state: "stopped", config_path: "" },
				),
			);

			expect(
				within(dialog()).getByText(
					"nginx.service is stopped. The route is still reported, and nothing answers it.",
				),
			).toBeInTheDocument();
		});

		it("warns when the route is no longer reported", () => {
			renderDialog(makeRow(), { stale: true });

			expect(
				within(dialog()).getByText(
					"This route is no longer reported. Showing the last known values.",
				),
			).toBeInTheDocument();
		});

		it("does not warn about staleness by default", () => {
			renderDialog(makeRow());
			expect(within(dialog()).queryByText(/no longer reported/)).not.toBeInTheDocument();
		});
	});

	describe("health check block", () => {
		function withContainer(
			checkOverrides: Partial<HealthCheckRecord> | null,
			routeOverrides: Partial<ProxyRouteRecord> = {},
			extras: { checksKnown?: boolean } = {},
		) {
			const web = makeContainer("shop-web-1");
			const checks = checkOverrides ? [makeCheck({ container: web.id, ...checkOverrides })] : [];
			return makeRow(
				{ upstreams: ["shop-web-1:80"], ...routeOverrides },
				{},
				{
					containers: [web],
					checks,
					checksKnown: extras.checksKnown,
				},
			);
		}

		it("describes a failing check with its last answer", () => {
			renderDialog(
				withContainer({
					status: "unhealthy",
					consecutive_failures: 3,
					last_status_code: 502,
				}),
			);

			const view = within(dialog());
			expect(view.getByText("Health check failing · 3×")).toBeInTheDocument();
			expect(
				view.getByText("Health check failing · 3×").closest(".border-l-destructive"),
			).not.toBeNull();
			expect(
				view.getByText("HTTP GET /health expects 200 · last answer 502 · 4m ago"),
			).toBeInTheDocument();
			expect(view.getByRole("link", { name: "View check" })).toHaveAttribute(
				"href",
				"/health-checks?server=srv-1",
			);
		});

		it("describes a passing check with its response time", () => {
			renderDialog(
				withContainer({ status: "healthy", last_success_ms: 38, last_status_code: 200 }),
			);

			const view = within(dialog());
			expect(view.getByText("Health check passing · 38 ms")).toBeInTheDocument();
			expect(
				view.getByText("Health check passing · 38 ms").closest(".border-l-destructive"),
			).toBeNull();
			expect(
				view.getByText("HTTP GET /health expects 200 · last answer 200 · 4m ago"),
			).toBeInTheDocument();
		});

		it("omits the response time and the last answer when they are unknown", () => {
			renderDialog(withContainer({ status: "healthy", last_success_ms: 0, last_status_code: 0 }));

			const view = within(dialog());
			expect(view.getByText("Health check passing")).toBeInTheDocument();
			expect(view.getByText("HTTP GET /health expects 200 · 4m ago")).toBeInTheDocument();
		});

		it("describes tcp and process checks", () => {
			const { unmount } = renderDialog(
				withContainer({ status: "healthy", check_type: "tcp", host: "10.0.0.5", port: 5432 }),
			);
			expect(within(dialog()).getByText(/^TCP 10\.0\.0\.5:5432/)).toBeInTheDocument();
			unmount();

			renderDialog(withContainer({ status: "healthy", check_type: "process", app_name: "worker" }));
			expect(within(dialog()).getByText(/^Process worker/)).toBeInTheDocument();
		});

		it("defaults the HTTP method to GET", () => {
			renderDialog(withContainer({ status: "healthy", method: "", last_status_code: 200 }));

			expect(within(dialog()).getByText(/^HTTP GET \/health expects 200/)).toBeInTheDocument();
		});

		it("says a check is waiting for its first result", () => {
			renderDialog(withContainer({ status: "unknown" }));
			expect(
				within(dialog()).getByText("Health check waiting for its first result"),
			).toBeInTheDocument();
		});

		it("says a check is paused", () => {
			renderDialog(withContainer({ enabled: false }));
			expect(within(dialog()).getByText("Health check paused")).toBeInTheDocument();
		});

		it("hides View check without health.view", () => {
			renderDialog(withContainer({ status: "healthy" }), { canViewChecks: false });
			expect(within(dialog()).queryByRole("link", { name: "View check" })).not.toBeInTheDocument();
		});

		it("offers Add check and hands over the resolved target", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { onAddCheck } = renderDialog(withContainer(null));

			const view = within(dialog());
			expect(view.getByText("No health check")).toBeInTheDocument();
			expect(view.getByText("A check would tell you when this answers again.")).toBeInTheDocument();
			await user.click(view.getByRole("button", { name: "Add check" }));

			expect(onAddCheck).toHaveBeenCalledTimes(1);
			const target = onAddCheck.mock.calls[0]?.[0] as ResolvedUpstream;
			expect(target.kind).toBe("container");
			expect(target.label).toBe("shop-web-1");
		});

		it("does not offer Add check without health.manage", () => {
			renderDialog(withContainer(null), { canManageChecks: false });

			const view = within(dialog());
			expect(view.getByText("No health check")).toBeInTheDocument();
			expect(view.queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
		});

		it("explains that raw upstreams cannot be checked", () => {
			renderDialog(makeRow({ upstreams: ["10.9.9.9:8080"] }));

			expect(
				within(dialog()).getByText(
					"Dockeeper can only check upstreams it can match to a container or host app.",
				),
			).toBeInTheDocument();
		});

		it("says there is nothing to check when the route has no upstream", () => {
			renderDialog(makeRow({ upstreams: [], middlewares: ["auth"] }));

			expect(
				within(dialog()).getByText("This route has no upstream to check."),
			).toBeInTheDocument();
		});

		it("mentions HTTPS only for an HTTPS redirect middleware", () => {
			const { unmount } = renderDialog(makeRow({ upstreams: [], middlewares: ["redirect-https"] }));
			expect(
				within(dialog()).getByText(
					"This route sends traffic on to HTTPS and has no upstream to check.",
				),
			).toBeInTheDocument();
			unmount();

			renderDialog(makeRow({ upstreams: [], middlewares: ["redirect-www"] }));
			expect(
				within(dialog()).getByText("This route has no upstream to check."),
			).toBeInTheDocument();
		});

		it("drops the block when health checks are not known", () => {
			renderDialog(withContainer({ status: "unhealthy" }, {}, { checksKnown: false }));

			const view = within(dialog());
			expect(view.queryByText(/Health check/)).not.toBeInTheDocument();
			expect(view.queryByText("No health check")).not.toBeInTheDocument();
		});
	});

	describe("footer", () => {
		it("opens the site in a new tab with a safe rel", () => {
			renderDialog(makeRow({ hosts: ["shop.example.test"], tls: true }));

			const link = within(dialog()).getByRole("link", { name: "Open site" });
			expect(link).toHaveAttribute("href", "https://shop.example.test/");
			expect(link).toHaveAttribute("target", "_blank");
			expect(link).toHaveAttribute("rel", "noopener noreferrer");
		});

		it("hides Open site for an invalid host", () => {
			renderDialog(makeRow({ hosts: ["*.example.test"] }));
			expect(within(dialog()).queryByText("Open site")).not.toBeInTheDocument();
		});

		it("closes from the footer, the header and Escape", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { onClose } = renderDialog(makeRow());

			const closes = within(dialog()).getAllByRole("button", { name: "Close" });
			expect(closes).toHaveLength(2);
			for (const close of closes) await user.click(close);
			await user.keyboard("{Escape}");

			expect(onClose).toHaveBeenCalledTimes(3);
		});
	});

	describe("fidelity to the frame", () => {
		function blockOf(title: string): HTMLElement {
			return within(dialog()).getByText(title).parentElement?.parentElement as HTMLElement;
		}

		it("keeps the port of a host app next to its name", () => {
			renderDialog(
				makeRow(
					{ upstreams: ["127.0.0.1:8787"] },
					{},
					{
						hostApps: [
							{
								id: "h1",
								name: "relay.service",
								source: "systemd",
								status: "running",
								ports: [8787],
							},
						] as unknown as HostAppRecord[],
					},
				),
			);

			expect(within(dialog()).getByText("relay:8787")).toBeInTheDocument();
		});

		it("gives the TLS pill a lock and the HTTP pill no icon", () => {
			const secure = renderDialog(makeRow({ tls: true }));
			expect(within(dialog()).getByText("TLS").querySelector("svg")).not.toBeNull();
			secure.unmount();

			renderDialog(makeRow({ tls: false }));
			expect(within(dialog()).getByText("HTTP").querySelector("svg")).toBeNull();
		});

		it("sets the facts and the middleware chips in mono", () => {
			renderDialog(makeRow({ paths: ["/api"], middlewares: ["rate-limit"] }));

			const view = within(dialog());
			expect(view.getByText("/api")).toHaveClass("font-mono");
			expect(view.getByText("rate-limit")).toHaveClass("font-mono");
		});

		it("offers Add check as a link, not as a second primary button", () => {
			const web = makeContainer("shop-web-1");
			renderDialog(makeRow({ upstreams: ["shop-web-1:80"] }, {}, { containers: [web] }));

			const action = within(dialog()).getByRole("button", { name: "Add check" });
			expect(action).toHaveClass("text-primary", "text-[12px]", "font-medium");
			expect(action).not.toHaveClass("bg-primary");
		});

		it("marks a failing check with a square left rule only", () => {
			const web = makeContainer("shop-web-1");
			renderDialog(
				makeRow(
					{ upstreams: ["shop-web-1:80"] },
					{},
					{
						containers: [web],
						checks: [
							makeCheck({ container: web.id, status: "unhealthy", consecutive_failures: 3 }),
						],
					},
				),
			);

			const block = blockOf("Health check failing · 3×");
			expect(block).toHaveClass("border-l-2", "border-l-destructive");
			expect(block).not.toHaveClass("border", "rounded-[10px]");
		});

		it("frames every other check block", () => {
			renderDialog(makeRow({ upstreams: [] }));

			expect(blockOf("No health check")).toHaveClass("border", "rounded-[10px]");
		});

		it("tints the header, close and check icons like the frame", () => {
			renderDialog(makeRow({ upstreams: [] }));
			const icon = (name: string) => dialog().querySelector(`svg.lucide-${name}`);

			expect(icon("route")).toHaveClass("text-foreground");
			expect(icon("heart-pulse")).toHaveClass("text-foreground");
			expect(within(dialog()).getAllByRole("button", { name: "Close" })[0]).toHaveClass(
				"text-subtle",
			);
		});

		it("keeps the 448 px inner grid of the frame", () => {
			renderDialog(makeRow({ middlewares: ["redirect-https", "rate-limit"] }));

			const chip = within(dialog()).getByText("rate-limit");
			expect(dialog()).toHaveClass("p-[21px]");
			expect(chip).toHaveClass("ring-1", "ring-inset");
			expect(chip.parentElement).toHaveClass("gap-x-[5px]");
			expect(within(dialog()).getByText("Host").closest(".ring-inset")).not.toBeNull();
		});

		it("lets a long host be cut instead of widening the dialog", () => {
			renderDialog(makeRow({ hosts: ["checkout-api.eu-west.example.test"] }));

			expect(dialog()).toHaveClass("grid-cols-[minmax(0,1fr)]");
			expect(within(dialog()).getByRole("heading")).toHaveAttribute(
				"title",
				"checkout-api.eu-west.example.test",
			);
		});

		it("breaks a long middleware name instead of cutting it", () => {
			renderDialog(makeRow({ middlewares: ["secure_headers_chain@docker"] }));

			expect(within(dialog()).getByText("secure_headers_chain@docker")).toHaveClass(
				"min-w-0",
				"break-all",
			);
		});

		it("offers no check on a disabled route", () => {
			const web = { ...makeContainer("shop-web-1"), status: "exited" };
			renderDialog(makeRow({ upstreams: ["shop-web-1:80"] }, {}, { containers: [web] }));

			expect(within(dialog()).getByText("Disabled")).toBeInTheDocument();
			expect(within(dialog()).getByText("No health check")).toBeInTheDocument();
			expect(within(dialog()).queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
		});

		it("scrolls inside a short viewport", () => {
			renderDialog(makeRow());

			expect(dialog()).toHaveClass("max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
		});

		it("fills its surfaces with a token that exists", () => {
			renderDialog(makeRow(), { stale: true });

			expect(dialog().innerHTML).not.toContain("elevated");
			expect(within(dialog()).getByText("TLS")).toHaveClass("bg-secondary");
		});
	});

	describe("focus", () => {
		function Harness({ row }: { row: RouteRow }) {
			const [open, setOpen] = useState(true);
			const [trigger, setTrigger] = useState<HTMLElement | null>(null);
			return (
				<MemoryRouter>
					<button ref={setTrigger} type="button">
						Open the route
					</button>
					<ProxyRouteDialog
						row={open ? row : undefined}
						stale={false}
						serverId="srv-1"
						serverName="Edge"
						canViewChecks
						canManageChecks
						returnFocusTo={() => trigger}
						onClose={() => setOpen(false)}
						onAddCheck={() => {}}
					/>
				</MemoryRouter>
			);
		}

		it("gives focus back without scrolling the table sideways", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			render(<Harness row={makeRow()} />);
			const focus = vi.spyOn(screen.getByText("Open the route"), "focus");

			await user.keyboard("{Escape}");

			await waitFor(() => expect(focus).toHaveBeenCalledWith({ preventScroll: true }));
		});

		it("returns focus to the row that opened it", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			render(<Harness row={makeRow()} />);

			await user.keyboard("{Escape}");

			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
			expect(screen.getByRole("button", { name: "Open the route" })).toHaveFocus();
		});
	});
});
