import { describe, expect, it } from "vitest";
import {
	canConnectToNetwork,
	containersOnNetwork,
	networkFlags,
	networkSummary,
	sortNetworks,
} from "../docker-networks";
import type { NetworkRecord, ServerContainer } from "@/types/pocketbase";

const network = (name: string, extra: Partial<NetworkRecord> = {}) =>
	({ id: name, name, driver: "bridge", subnet: "", internal: false, ...extra }) as NetworkRecord;

const container = (name: string, networks: unknown) =>
	({ id: name, name, status: "running", networks }) as ServerContainer;

const containers = [
	container("web", { proxy: {}, api: {} }),
	container("api", JSON.stringify({ proxy: {}, data: {} })),
	container("db", { data: {} }),
	container("cache", null),
];

describe("docker networks", () => {
	it("lists the members of a network by name", () => {
		expect(containersOnNetwork(containers, "proxy").map((c) => c.name)).toEqual(["api", "web"]);
		expect(containersOnNetwork(containers, "missing")).toEqual([]);
	});

	it("sorts by member count and then by name", () => {
		const sorted = sortNetworks(
			[network("zeta"), network("api"), network("proxy"), network("data")],
			containers,
		);

		expect(sorted.map((n) => n.name)).toEqual(["data", "proxy", "api", "zeta"]);
		expect(sortNetworks([network("b"), network("a")], null).map((n) => n.name)).toEqual(["a", "b"]);
	});

	it("flags internal and built-in networks and refuses connecting to host and none", () => {
		expect(networkFlags(network("data", { internal: true }))).toEqual(["internal"]);
		expect(networkFlags(network("bridge"))).toEqual(["built-in"]);
		expect(networkFlags(network("proxy"))).toEqual([]);
		expect(canConnectToNetwork(network("bridge"))).toBe(true);
		expect(canConnectToNetwork(network("host", { driver: "host" }))).toBe(false);
		expect(canConnectToNetwork(network("none", { driver: "null" }))).toBe(false);
	});

	it("summarises driver and subnet", () => {
		expect(networkSummary(network("proxy", { subnet: "172.18.0.0/16" }))).toBe(
			"bridge · 172.18.0.0/16",
		);
		expect(networkSummary(network("none", { driver: "null" }))).toBe("null");
	});
});
