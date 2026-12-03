import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
	ContainerRecord,
	HealthCheckRecord,
	HostAppRecord,
	ProxyInstanceRecord,
	ProxyRouteRecord,
	ServerRecord,
} from "@/types/pocketbase";
import { NetworkProxyTab } from "../network-proxy-tab";

vi.mock("../network-rail", () => ({
	NetworkRail: (props: { isOffline: boolean; serverName: string }) => (
		<div data-testid="rail" data-offline={String(props.isOffline)} data-server={props.serverName} />
	),
}));

const mocks = vi.hoisted(() => ({
	capabilities: new Set<string>(),
	historyEnabled: [] as Array<boolean | undefined>,
	historyFailed: false,
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => mocks.capabilities.has(capability),
}));

vi.mock("@/hooks/use-connectivity-history", () => ({
	useConnectivityHistory: (_serverId: string, enabled?: boolean) => {
		mocks.historyEnabled.push(enabled);
		return mocks.historyFailed
			? { data: undefined, isError: true, isPending: false }
			: { data: [], isError: false, isPending: false };
	},
}));

vi.mock("@/components/health-checks/health-check-dialog", () => ({
	HealthCheckDialog: (props: {
		open: boolean;
		serverID?: string;
		initialTargetType?: string;
		initialContainer?: string;
		initialAppSource?: string;
		initialAppName?: string;
		initialPort?: number;
		initialName?: string;
		returnFocusTo?: () => HTMLElement | null;
	}) => <CheckDialogStub {...props} />,
}));

function CheckDialogStub(props: {
	open: boolean;
	serverID?: string;
	initialTargetType?: string;
	initialContainer?: string;
	initialAppSource?: string;
	initialAppName?: string;
	initialPort?: number;
	initialName?: string;
	returnFocusTo?: () => HTMLElement | null;
}) {
	const [name] = useState(props.initialName);
	if (!props.open) return null;
	return (
		<div
			data-testid="check-dialog"
			data-server={props.serverID}
			data-type={props.initialTargetType}
			data-container={props.initialContainer}
			data-source={props.initialAppSource}
			data-app={props.initialAppName}
			data-port={props.initialPort}
			data-name={name}
		>
			<button type="button" onClick={() => props.returnFocusTo?.()?.focus()}>
				give focus back
			</button>
		</div>
	);
}

const NOW = new Date("2026-12-02T12:00:00.000Z");

let sequence = 0;

function nextId(prefix: string) {
	sequence += 1;
	return `${prefix}-${sequence}`;
}

const server = {
	id: "srv-1",
	name: "Edge",
	status: "online",
	connectivity_status: "healthy",
	connectivity_checked_at: new Date(NOW.getTime() - 30_000).toISOString(),
	connectivity_details: null,
} as unknown as ServerRecord;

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
		routes_count: 1,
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
		instance_kind: instance.kind,
		instance_source: instance.source,
		instance_app: instance.app,
		server: "srv-1",
		name: "shop",
		hosts: ["shop.example.test"],
		paths: ["/"],
		upstreams: [],
		tls: true,
		middlewares: [],
		status: "healthy",
		provider: "nginx",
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

type TabProps = React.ComponentProps<typeof NetworkProxyTab>;

function baseProps(overrides: Partial<TabProps> = {}): TabProps {
	return {
		server,
		serverId: "srv-1",
		pending: false,
		isOffline: false,
		instances: [],
		instancesFailed: false,
		routes: [],
		totalRoutes: 0,
		routesFailed: false,
		containers: [],
		hostApps: [] as HostAppRecord[],
		checks: [] as HealthCheckRecord[],
		known: { containers: true, hostApps: true, checks: true },
		portsState: { pending: false, failed: false },
		onRetry: vi.fn(),
		...overrides,
	};
}

function renderTab(overrides: Partial<TabProps> = {}, capabilities: string[] = []) {
	mocks.capabilities = new Set(capabilities);
	const props = baseProps(overrides);
	const view = render(
		<MemoryRouter>
			<NetworkProxyTab {...props} />
		</MemoryRouter>,
	);
	return {
		...view,
		props,
		update(next: Partial<TabProps>) {
			view.rerender(
				<MemoryRouter>
					<NetworkProxyTab {...props} {...next} />
				</MemoryRouter>,
			);
		},
	};
}

function oneRoute(
	routeOverrides: Partial<ProxyRouteRecord> = {},
	containers: ContainerRecord[] = [],
) {
	const instance = makeInstance();
	return { instance, route: makeRoute(instance, routeOverrides), containers };
}

describe("NetworkProxyTab", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(NOW);
		mocks.historyEnabled = [];
		mocks.historyFailed = false;
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("states", () => {
		it("keeps the networks rail beside every state of a Docker server", () => {
			const view = renderTab();
			expect(screen.getByTestId("rail")).toHaveAttribute("data-server", "Edge");

			view.update({ isOffline: true });
			expect(screen.getByTestId("rail")).toHaveAttribute("data-offline", "true");
		});

		it("has no rail on a host without Docker", () => {
			renderTab({ server: { ...server, orchestrator: "none" } as ServerRecord });

			expect(screen.queryByTestId("rail")).not.toBeInTheDocument();
		});

		it("shows only the loading state while the proxy queries are pending", () => {
			renderTab({ pending: true });

			expect(screen.queryByRole("region", { name: "Connectivity" })).not.toBeInTheDocument();
			expect(screen.queryByText("No proxy detected")).not.toBeInTheDocument();
			expect(screen.queryByRole("table")).not.toBeInTheDocument();
		});

		it("shows the strip above the panel when there are routes", () => {
			const { instance, route } = oneRoute();
			renderTab({ instances: [instance], routes: [route], totalRoutes: 1 });

			expect(screen.getByRole("region", { name: "Connectivity" })).toBeInTheDocument();
			expect(screen.getByRole("table", { name: "Proxy routes" })).toBeInTheDocument();
		});

		it("shows the panel for instances alone", () => {
			const instance = makeInstance();
			renderTab({ instances: [instance] });

			expect(screen.getByText("No routes yet")).toBeInTheDocument();
		});

		it("is empty, with the strip, when nothing was loaded even if the server counts routes", () => {
			renderTab({ totalRoutes: 23 });

			expect(screen.getByText("No proxy detected")).toBeInTheDocument();
			expect(screen.getByRole("region", { name: "Connectivity" })).toBeInTheDocument();
		});

		it("shows the error state with the strip when both queries failed", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = renderTab({ instancesFailed: true, routesFailed: true });

			expect(screen.getByText("Couldn't load proxy routes")).toBeInTheDocument();
			expect(screen.getByRole("region", { name: "Connectivity" })).toBeInTheDocument();
			await user.click(screen.getByRole("button", { name: /retry/i }));
			expect(props.onRetry).toHaveBeenCalledTimes(1);
		});

		it("shows the error state when one query failed and the other returned nothing", () => {
			renderTab({ routesFailed: true });
			expect(screen.getByText("Couldn't load proxy routes")).toBeInTheDocument();
		});

		it("keeps the panel and warns when one query failed but the other has rows", () => {
			const instance = makeInstance();
			renderTab({ instances: [instance], routesFailed: true });

			expect(screen.getByText("Some proxy data couldn't be loaded")).toBeInTheDocument();
			expect(screen.getByText("Couldn't load the routes of these proxies")).toBeInTheDocument();
			expect(screen.queryByText("Couldn't load proxy routes")).not.toBeInTheDocument();
		});

		it("treats failed instances as an unknown proxy state", () => {
			const { route } = oneRoute({ status: "healthy" });
			renderTab({ routes: [route], totalRoutes: 1, instancesFailed: true });

			const row = within(screen.getByRole("table", { name: "Proxy routes" })).getAllByRole(
				"row",
			)[1];
			expect(within(row as HTMLElement).getByText("Unknown")).toBeInTheDocument();
			expect(screen.getByText("Some proxy data couldn't be loaded")).toBeInTheDocument();
		});

		it("shows the offline state when there is nothing to list", () => {
			renderTab({ isOffline: true, server: { ...server, status: "offline" } as ServerRecord });

			expect(screen.queryByText("No proxy detected")).not.toBeInTheDocument();
			expect(screen.getByText(/^No probe since/)).toBeInTheDocument();
		});

		it("prefers the error state over offline and hides the strip for an offline server", () => {
			renderTab({
				isOffline: true,
				server: { ...server, status: "offline" } as ServerRecord,
				instancesFailed: true,
				routesFailed: true,
			});

			expect(screen.getByText("Couldn't load proxy routes")).toBeInTheDocument();
			expect(screen.queryByRole("region", { name: "Connectivity" })).not.toBeInTheDocument();
		});

		it("only reads the connectivity history for an online tab that is not loading", () => {
			const { unmount } = renderTab({ pending: true });
			unmount();
			const { unmount: unmountOffline } = renderTab({ isOffline: true });
			unmountOffline();
			renderTab();

			expect(mocks.historyEnabled).toEqual([false, false, true]);
		});

		it("shows the offline state without the strip and with the last known route status", () => {
			const { instance, route } = oneRoute({ status: "degraded" });
			renderTab({
				isOffline: true,
				server: { ...server, status: "offline" } as ServerRecord,
				instances: [instance],
				routes: [route],
				totalRoutes: 1,
			});

			expect(screen.queryByRole("region", { name: "Connectivity" })).not.toBeInTheDocument();
			expect(screen.getByText("Degraded")).toBeInTheDocument();
			expect(screen.queryByText("Active")).not.toBeInTheDocument();
		});
	});

	describe("route details", () => {
		function openable() {
			const web = makeContainer("shop-web-1");
			const { instance, route } = oneRoute({ upstreams: ["shop-web-1:80"] });
			return {
				web,
				instance,
				route,
				props: {
					instances: [instance],
					routes: [route],
					totalRoutes: 1,
					containers: [web],
				},
			};
		}

		it("opens the dialog from a route and returns focus to the route button", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			renderTab(props);

			const button = screen.getByRole("button", { name: "Open details for shop.example.test" });
			await user.click(button);
			const dialog = screen.getByRole("dialog");
			expect(
				within(dialog).getByRole("heading", { name: "shop.example.test" }),
			).toBeInTheDocument();

			await user.keyboard("{Escape}");

			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
			expect(button).toHaveFocus();
		});

		it("keeps the dialog open when a refetch gives the same route new ids", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { instance, route, web } = openable();
			const view = renderTab({
				instances: [instance],
				routes: [route],
				totalRoutes: 1,
				containers: [web],
			});

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			expect(screen.getByRole("dialog")).toBeInTheDocument();

			const freshInstance = { ...instance, id: nextId("i") };
			const freshRoute = { ...route, id: nextId("r"), instance: freshInstance.id };
			view.update({ instances: [freshInstance], routes: [freshRoute], containers: [web] });

			expect(screen.getByRole("dialog")).toBeInTheDocument();
			expect(screen.queryByText(/no longer reported/)).not.toBeInTheDocument();
		});

		it("keeps the last known values when the route disappears", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			const view = renderTab(props);

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			view.update({ routes: [], totalRoutes: 0 });

			const dialog = screen.getByRole("dialog");
			expect(within(dialog).getByText(/no longer reported/)).toBeInTheDocument();
			expect(
				within(dialog).getByRole("heading", { name: "shop.example.test" }),
			).toBeInTheDocument();
		});

		it("keeps the dialog while the routes are one report ahead of the instances", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { instance, route, web } = openable();
			const view = renderTab({
				instances: [instance],
				routes: [route],
				totalRoutes: 1,
				containers: [web],
			});

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			view.update({
				routes: [{ ...route, id: nextId("r"), instance: nextId("i") }],
				containers: [web],
				instances: [instance],
			});

			expect(screen.getByRole("dialog")).toBeInTheDocument();
			expect(screen.queryByText(/no longer reported/)).not.toBeInTheDocument();
		});

		it("keeps the dialog when the next report has no proxy at all", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			const view = renderTab(props);

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			view.update({ instances: [], routes: [], totalRoutes: 0 });

			const dialog = screen.getByRole("dialog");
			expect(within(dialog).getByText(/no longer reported/)).toBeInTheDocument();
			expect(screen.getByText("No proxy detected")).toBeInTheDocument();
		});

		it("keeps the new check form when the server goes offline", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			const view = renderTab(props, ["health.view", "health.manage"]);

			await user.click(screen.getByRole("button", { name: "Add check" }));
			view.update({ isOffline: true });

			expect(screen.getByTestId("check-dialog")).toBeInTheDocument();
		});

		it("tells the check form to give focus back to the route button", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			renderTab(props, ["health.view", "health.manage"]);

			await user.click(screen.getByRole("button", { name: "Add check" }));
			await user.click(screen.getByRole("button", { name: "give focus back" }));

			expect(
				screen.getByRole("button", { name: "Open details for shop.example.test" }),
			).toHaveFocus();
		});

		it("gives focus back to the route button when Add check starts in the dialog", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			renderTab(props, ["health.view", "health.manage"]);

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			await user.click(
				within(screen.getByRole("dialog")).getByRole("button", { name: "Add check" }),
			);
			await user.click(screen.getByRole("button", { name: "give focus back" }));

			expect(
				screen.getByRole("button", { name: "Open details for shop.example.test" }),
			).toHaveFocus();
		});

		it("finds the route button again after the table was remounted", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			const view = renderTab(props, ["health.view", "health.manage"]);

			await user.click(screen.getByRole("button", { name: "Add check" }));
			view.update({ isOffline: true });
			view.update({ isOffline: false });
			await user.click(screen.getByRole("button", { name: "give focus back" }));

			expect(
				screen.getByRole("button", { name: "Open details for shop.example.test" }),
			).toHaveFocus();
		});

		it("returns to the rebuilt row when the dialog closes after a remount", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			const view = renderTab(props);

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			view.update({ isOffline: true });
			view.update({ isOffline: false });
			await user.keyboard("{Escape}");

			await waitFor(() =>
				expect(
					screen.getByRole("button", { name: "Open details for shop.example.test" }),
				).toHaveFocus(),
			);
		});

		it("keeps focus in the panel when the opening row is gone", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			const view = renderTab(props);

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			view.update({ routes: [], totalRoutes: 0 });
			await user.keyboard("{Escape}");

			await waitFor(() =>
				expect(screen.getByRole("textbox", { name: "Filter by host or upstream" })).toHaveFocus(),
			);
		});

		it("lists the routes even when no instance came back", () => {
			const { route } = oneRoute();
			renderTab({ instances: [], routes: [route], totalRoutes: 23 });

			expect(screen.getByRole("table", { name: "Proxy routes" })).toBeInTheDocument();
			expect(screen.queryByText("No proxy detected")).not.toBeInTheDocument();
		});

		it("draws the strip without a trace when the history cannot be read", () => {
			mocks.historyFailed = true;
			const { instance, route } = oneRoute();
			renderTab({ instances: [instance], routes: [route], totalRoutes: 1 });

			const internet = screen.getByRole("group", { name: "Internet" });
			expect(within(internet).getByRole("img").querySelectorAll("span")).toHaveLength(0);
		});

		it("forgets the route after the dialog is closed", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = openable();
			const view = renderTab(props);

			await user.click(screen.getByRole("button", { name: "Open details for shop.example.test" }));
			await user.keyboard("{Escape}");
			view.update({ routes: [], totalRoutes: 0 });

			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});
	});

	describe("add check", () => {
		function checkable() {
			const web = makeContainer("shop-web-1", {
				ports: [{ PrivatePort: 8080, PublicPort: 3000, Type: "tcp" }],
			});
			const other = makeContainer("shop-api-1");
			const instance = makeInstance();
			const routes = [
				makeRoute(instance, { hosts: ["a.example.test"], upstreams: ["127.0.0.1:3000"] }),
				makeRoute(instance, { hosts: ["b.example.test"], upstreams: ["shop-api-1:9000"] }),
			];
			return {
				web,
				other,
				props: {
					instances: [instance],
					routes,
					totalRoutes: 2,
					containers: [web, other],
				},
			};
		}

		it("opens the health check dialog with the target container, its private port and a name", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props, web } = checkable();
			renderTab(props, ["health.manage"]);

			const row = screen.getAllByRole("row")[1] as HTMLElement;
			await user.click(within(row).getByRole("button", { name: "Add check" }));

			const stub = screen.getByTestId("check-dialog");
			expect(stub).toHaveAttribute("data-server", "srv-1");
			expect(stub).toHaveAttribute("data-type", "container");
			expect(stub).toHaveAttribute("data-container", web.id);
			expect(stub).toHaveAttribute("data-port", "8080");
			expect(stub).toHaveAttribute("data-name", "shop-web-1 check");
		});

		it("opens the health check dialog for a host app target", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const instance = makeInstance();
			const api = {
				id: "h-1",
				server: "srv-1",
				name: "api.service",
				source: "systemd",
				status: "running",
				ports: [8081],
			} as HostAppRecord;
			renderTab(
				{
					instances: [instance],
					routes: [makeRoute(instance, { upstreams: ["127.0.0.1:8081"] })],
					totalRoutes: 1,
					hostApps: [api],
				},
				["health.manage"],
			);

			await user.click(screen.getByRole("button", { name: "Add check" }));

			const stub = screen.getByTestId("check-dialog");
			expect(stub).toHaveAttribute("data-type", "host_app");
			expect(stub).toHaveAttribute("data-source", "systemd");
			expect(stub).toHaveAttribute("data-app", "api.service");
			expect(stub).toHaveAttribute("data-port", "8081");
		});

		it("remounts the health check dialog when another target is chosen", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = checkable();
			renderTab(props, ["health.manage"]);

			const rows = screen.getAllByRole("row");
			await user.click(within(rows[1] as HTMLElement).getByRole("button", { name: "Add check" }));
			expect(screen.getByTestId("check-dialog")).toHaveAttribute("data-name", "shop-web-1 check");

			await user.click(within(rows[2] as HTMLElement).getByRole("button", { name: "Add check" }));
			expect(screen.getByTestId("check-dialog")).toHaveAttribute("data-name", "shop-api-1 check");
		});

		it("closes the route dialog before opening the health check dialog", async () => {
			vi.useRealTimers();
			const user = userEvent.setup();
			const { props } = checkable();
			renderTab(props, ["health.manage"]);

			await user.click(screen.getByRole("button", { name: "Open details for a.example.test" }));
			await user.click(
				within(screen.getByRole("dialog")).getByRole("button", { name: "Add check" }),
			);

			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
			expect(screen.getByTestId("check-dialog")).toBeInTheDocument();
		});

		it("does not offer Add check without health.manage", () => {
			const { props } = checkable();
			renderTab(props, []);

			expect(screen.queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
		});
	});

	describe("degradation", () => {
		it("shows raw upstreams and no Disabled, Add check or check state without the sources", () => {
			const stopped = makeContainer("shop-web-1", { status: "exited" });
			const instance = makeInstance();
			renderTab(
				{
					instances: [instance],
					routes: [makeRoute(instance, { upstreams: ["shop-web-1:80"] })],
					totalRoutes: 1,
					containers: [stopped],
					known: { containers: false, hostApps: false, checks: false },
				},
				["health.manage"],
			);

			const row = screen.getAllByRole("row")[1] as HTMLElement;
			expect(within(row).getByText("shop-web-1:80")).toHaveClass("font-mono");
			expect(within(row).getByText("Active")).toBeInTheDocument();
			expect(within(row).queryByText("Disabled")).not.toBeInTheDocument();
			expect(within(row).queryByRole("button", { name: "Add check" })).not.toBeInTheDocument();
			expect(within(row).getByTitle("Health checks unavailable")).toBeInTheDocument();
		});

		it("derives Disabled from a stopped container when the containers are known", () => {
			const stopped = makeContainer("shop-web-1", { status: "exited" });
			const instance = makeInstance();
			renderTab({
				instances: [instance],
				routes: [makeRoute(instance, { upstreams: ["shop-web-1:80"] })],
				totalRoutes: 1,
				containers: [stopped],
			});

			expect(
				within(screen.getAllByRole("row")[1] as HTMLElement).getByText("Disabled"),
			).toBeInTheDocument();
		});
	});

	it("notes truncation when the server holds more routes than were loaded", () => {
		const { instance, route } = oneRoute();
		renderTab({ instances: [instance], routes: [route], totalRoutes: 140 });

		expect(screen.getByText(/Showing the first 1 of 140 routes\./)).toBeInTheDocument();
	});
});
