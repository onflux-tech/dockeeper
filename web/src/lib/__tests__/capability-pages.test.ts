import { describe, expect, it } from "vitest";
import { ALL_CAPS } from "@/lib/capabilities";
import { capabilityPageName } from "../capability-pages";

describe("capabilityPageName", () => {
	it.each([
		["servers.view", "Servers"],
		["servers.manage", "Servers"],
		["host.apps.view", "Apps"],
		["compose.view", "Stacks"],
		["networks.view", "Network"],
		["volumes.manage", "Storage"],
		["health.view", "Health checks"],
		["audit.view", "Audit log"],
		["events.view", "Activity"],
		["users.view", "Users"],
	])("names %s as %s", (capability, name) => {
		expect(capabilityPageName(capability)).toBe(name);
	});

	it("falls back to this page for an unknown domain", () => {
		expect(capabilityPageName("mystery.view")).toBe("this page");
		expect(capabilityPageName("")).toBe("this page");
	});

	it("does not match a domain by prefix", () => {
		expect(capabilityPageName("host.view")).toBe("this page");
		expect(capabilityPageName("serverless.view")).toBe("this page");
	});

	it("names every capability the product defines", () => {
		const unnamed = ALL_CAPS.filter((capability) => capabilityPageName(capability) === "this page");
		expect(unnamed).toEqual([]);
	});
});
