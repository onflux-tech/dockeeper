import { describe, expect, it } from "vitest";
import { eventTypeLabel } from "../events";

describe("eventTypeLabel", () => {
	it("turns an event type into a title", () => {
		expect(eventTypeLabel("container.started")).toBe("Container Started");
		expect(eventTypeLabel("backup.failed")).toBe("Backup Failed");
	});
});
