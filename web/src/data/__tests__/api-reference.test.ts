import { describe, expect, it } from "vitest";
import { apiGroups } from "../api-reference";

describe("api reference", () => {
	it("documents the volume inspect capability as volumes.view", () => {
		const volumes = apiGroups.find((group) => group.id === "volumes");
		const inspect = volumes?.endpoints.find((endpoint) => endpoint.id === "volumes-inspect");

		expect(inspect?.capability).toBe("volumes.view");
	});
});
