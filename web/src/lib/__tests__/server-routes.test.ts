import { describe, expect, it } from "vitest";
import {
	composeReturnPath,
	proxyRouteKey,
	serverResourcePath,
	serverScopedHref,
} from "../server-routes";

describe("server routes", () => {
	it("moves legacy resource links to the server route", () => {
		expect(serverScopedHref("/networks?search=db&server=s1")).toBe(
			"/servers/s1/networks?search=db",
		);
		expect(serverScopedHref("/volumes?server=s1")).toBe("/servers/s1/volumes");
		expect(serverScopedHref("/compose?server=s1")).toBe("/servers/s1/compose");
		expect(serverScopedHref("/proxies?server=s1")).toBe("/servers/s1/proxies");
		expect(serverScopedHref("/traefik?search=api&server=s1")).toBe(
			"/servers/s1/proxies?search=api",
		);
	});

	it("keeps links that do not belong to a server resource", () => {
		expect(serverScopedHref("/apps?server=s1")).toBe("/apps?server=s1");
		expect(serverScopedHref("/images?search=api&server=s1")).toBe("/images?search=api&server=s1");
		expect(serverScopedHref("/containers/c1")).toBe("/containers/c1");
		expect(serverScopedHref("/servers/s1")).toBe("/servers/s1");
		expect(serverScopedHref("/networks?search=db")).toBe("/networks?search=db");
	});

	it("builds the server resource path", () => {
		expect(serverResourcePath("s1", "volumes")).toBe("/servers/s1/volumes");
		expect(serverResourcePath("a b", "networks")).toBe("/servers/a%20b/networks");
	});

	it("returns to the server compose page", () => {
		expect(composeReturnPath("s1")).toBe("/servers/s1/compose");
		expect(composeReturnPath(undefined)).toBe("/servers");
	});

	it("keys the proxies route by the server and query", () => {
		expect(proxyRouteKey("s1", "?search=db")).toBe("s1:?search=db");
		expect(proxyRouteKey("s1", "")).toBe("s1:");
	});
});
