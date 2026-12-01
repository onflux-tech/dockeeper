import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerRecord } from "@/types/pocketbase";
import { RuleDialog } from "../rule-dialog";

const mocks = vi.hoisted(() => ({
	createMutate: vi.fn(),
	updateMutate: vi.fn(),
}));

vi.mock("@/hooks/use-alerts", () => ({
	useCreateRule: () => ({ mutate: mocks.createMutate, isPending: false }),
	useUpdateRule: () => ({ mutate: mocks.updateMutate, isPending: false }),
}));

const serverFixture = {
	id: "srv1",
	name: "fra-prod-01",
} as ServerRecord;

describe("RuleDialog", () => {
	beforeEach(() => {
		mocks.createMutate.mockClear();
		mocks.updateMutate.mockClear();
	});

	it("pre-selects defaultServerId when opened for creation", async () => {
		const user = userEvent.setup();
		render(
			<RuleDialog
				open
				onOpenChange={vi.fn()}
				servers={[serverFixture]}
				containers={[]}
				hostApps={[]}
				channels={[]}
				defaultServerId="srv1"
			/>,
		);

		await user.type(screen.getByPlaceholderText(/High CPU Alert/i), "CPU alert");
		await user.click(screen.getByRole("button", { name: "Create Rule" }));

		expect(mocks.createMutate).toHaveBeenCalledWith(
			expect.objectContaining({
				name: "CPU alert",
				target_type: "server",
				target_id: "srv1",
			}),
			expect.anything(),
		);
	});
});
