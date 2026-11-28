import { describe, expect, it } from "vitest";
import { ALL_CAPS, CAP_DOMAINS } from "../capabilities";

describe("capability selector rows", () => {
	it("lists the network and volume read capabilities", () => {
		expect(CAP_DOMAINS.find((d) => d.domain === "Networks")?.caps).toEqual([
			"networks.view",
			"networks.manage",
		]);
		expect(CAP_DOMAINS.find((d) => d.domain === "Volumes")?.caps).toEqual([
			"volumes.view",
			"volumes.manage",
		]);
		expect(ALL_CAPS).toContain("networks.view");
		expect(ALL_CAPS).toContain("volumes.view");
	});
});
