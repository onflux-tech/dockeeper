import { describe, expect, it } from "vitest";
import { navigation } from "../navigation";

describe("navigation", () => {
	it("adds Apps under Overview after Servers", () => {
		expect(navigation[0].items.map((item) => item.href)).toEqual(["/", "/servers", "/apps"]);
	});

	it("gates networks and volumes with their read capabilities", () => {
		const items = navigation.flatMap((group) => group.items);
		expect(items.find((item) => item.href === "/networks")?.capability).toBe("networks.view");
		expect(items.find((item) => item.href === "/volumes")?.capability).toBe("volumes.view");
	});
});
