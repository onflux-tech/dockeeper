import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { proxyRouteKey } from "@/lib/server-routes";

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		if (name === "servers") {
			return {
				data: {
					items: [{ id: "s1", name: "TakeFlow PROD", hostname: "takeflow" }],
					totalItems: 1,
				},
				isLoading: false,
			};
		}
		return { data: { items: [], totalItems: 0 }, isLoading: false };
	},
}));

const proxyCalls: Record<string, unknown>[] = [];

vi.mock("@/hooks/use-proxies", () => ({
	useProxyInstances: (options: Record<string, unknown>) => {
		proxyCalls.push(options);
		return {
			data: {
				items: [
					{
						id: "inst1",
						server: "srv1",
						kind: "nginx",
						source: "systemd",
						app: "nginx.service",
						version: "1.24",
						config_path: "/etc/nginx/nginx.conf",
						admin_url: "",
						status: "healthy",
						last_seen: "2026-11-21T20:00:00Z",
					},
				],
				totalItems: 1,
				totalPages: 1,
				page: 1,
				perPage: 25,
			},
			isLoading: false,
		};
	},
	useProxyRoutes: (options: Record<string, unknown>) => {
		proxyCalls.push(options);
		return {
			data: {
				items: [
					{
						id: "route1",
						instance: "inst1",
						server: "srv1",
						name: "app",
						hosts: ["app.example.com"],
						paths: ["/"],
						upstreams: ["127.0.0.1:3000"],
						tls: true,
						middlewares: [],
						status: "healthy",
						provider: "nginx",
					},
				],
				totalItems: 1,
				totalPages: 1,
				page: 1,
				perPage: 25,
			},
			isLoading: false,
		};
	},
}));

import ProxiesPage from "../proxies";

describe("ProxiesPage", () => {
	it("lists proxy instances and routes", () => {
		render(
			<MemoryRouter>
				<ProxiesPage />
			</MemoryRouter>,
		);

		expect(screen.getAllByText("nginx").length).toBeGreaterThan(0);
		expect(screen.getByText("app.example.com")).toBeInTheDocument();
		expect(screen.getByText("127.0.0.1:3000")).toBeInTheDocument();
	});

	it("locks the page to the server route", () => {
		render(
			<MemoryRouter>
				<ProxiesPage serverId="s1" />
			</MemoryRouter>,
		);

		expect(proxyCalls.at(-1)).toEqual(expect.objectContaining({ server: "s1" }));
		expect(screen.queryByText("TakeFlow PROD")).not.toBeInTheDocument();
	});

	it("reads the search and kind from the URL", () => {
		render(
			<MemoryRouter initialEntries={["/servers/s1/proxies?search=db&kind=nginx"]}>
				<ProxiesPage serverId="s1" />
			</MemoryRouter>,
		);

		expect(proxyCalls.at(-1)).toEqual(
			expect.objectContaining({ server: "s1", search: "db", kind: "nginx" }),
		);
	});

	it("uses the route key helper for the server query", () => {
		expect(proxyRouteKey("s1", "?search=api")).toBe("s1:?search=api");
		render(
			<MemoryRouter initialEntries={["/servers/s1/proxies?search=api"]}>
				<ProxiesPage key={proxyRouteKey("s1", "?search=api")} serverId="s1" />
			</MemoryRouter>,
		);

		expect(proxyCalls.at(-1)).toEqual(
			expect.objectContaining({ server: "s1", search: "api", kind: undefined }),
		);
	});
});
