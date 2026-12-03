import { describe, expect, it } from "vitest";
import { checkAddressing } from "../subnet";

const networks = [
	{ name: "bridge", subnet: "172.17.0.0/16" },
	{ name: "api_default", subnet: "172.19.0.0/16" },
	{ name: "host", subnet: "" },
];

describe("checkAddressing", () => {
	it("stays quiet without a subnet or gateway", () => {
		expect(checkAddressing("", "", networks)).toBeNull();
	});

	it("confirms a subnet that fits the host", () => {
		expect(checkAddressing("172.20.0.0/16", "172.20.0.1", networks)).toEqual({
			ok: true,
			message:
				"Gateway is inside the subnet, and the subnet doesn't overlap the 3 networks on this host.",
		});
		expect(checkAddressing("172.20.0.0/16", "", networks)).toEqual({
			ok: true,
			message: "The subnet doesn't overlap the 3 networks on this host.",
		});
		expect(checkAddressing("fd00::/64", "", networks)).toBeNull();
	});

	it("explains what is wrong", () => {
		const message = (subnet: string, gateway = "") =>
			checkAddressing(subnet, gateway, networks)?.message;

		expect(message("172.20.0.0")).toBe("Subnet must look like 172.20.0.0/16.");
		expect(message("172.20.0.0/33")).toBe("Subnet must look like 172.20.0.0/16.");
		expect(message("172.19.4.0/24")).toBe("Subnet overlaps api_default (172.19.0.0/16).");
		expect(message("172.0.0.0/8")).toBe("Subnet overlaps bridge (172.17.0.0/16).");
		expect(message("10.1.0.0/24", "10.2.0.1")).toBe("Gateway 10.2.0.1 is outside 10.1.0.0/24.");
		expect(message("10.1.0.0/24", "10.1.0.999")).toBe("Gateway must be an IPv4 address.");
		expect(message("", "10.1.0.1")).toBe("A gateway needs a subnet.");
		expect(checkAddressing("172.19.4.0/24", "", networks)?.ok).toBe(false);
	});
});
