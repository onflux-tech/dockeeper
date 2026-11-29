import { describe, expect, it } from "vitest";
import { apiGroups } from "../api-reference";

describe("api reference", () => {
	it("documents the volume inspect capability as volumes.view", () => {
		const volumes = apiGroups.find((group) => group.id === "volumes");
		const inspect = volumes?.endpoints.find((endpoint) => endpoint.id === "volumes-inspect");

		expect(inspect?.capability).toBe("volumes.view");
	});

	it("documents the tag route capabilities", () => {
		const tags = apiGroups.find((group) => group.id === "tags");
		const expected: Record<string, string> = {
			"tags-list": "tags.view",
			"tags-names": "tags.view",
			"tags-create": "tags.manage",
			"tags-delete": "tags.manage",
			"tags-bulk-assign": "tags.manage",
			"tags-bulk-remove": "tags.manage",
		};

		for (const [id, capability] of Object.entries(expected)) {
			const endpoint = tags?.endpoints.find((item) => item.id === id);
			expect(endpoint?.capability, id).toBe(capability);
		}
	});
});
