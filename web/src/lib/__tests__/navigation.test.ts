import { describe, expect, it } from "vitest";
import { navigation } from "../navigation";

describe("navigation", () => {
	it("keeps the five shell items in order", () => {
		expect(navigation.map((item) => item.href)).toEqual([
			"/",
			"/servers",
			"/alerts",
			"/events",
			"/settings",
		]);
	});

	it("gates items with their read capabilities", () => {
		expect(navigation.find((item) => item.href === "/")?.capability).toBeUndefined();
		expect(navigation.find((item) => item.href === "/servers")?.capability).toBe("servers.view");
		expect(navigation.find((item) => item.href === "/alerts")?.capability).toBe("alerts.view");
		expect(navigation.find((item) => item.href === "/events")?.capability).toBe("events.view");
		expect(navigation.find((item) => item.href === "/settings")?.capability).toBe("settings.view");
	});
});
