import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { HostAppRecord } from "@/types/pocketbase";
import { HostActionsMenu } from "../host-actions-menu";

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
}));
vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({ data: { items: [] } }),
}));
vi.mock("@/hooks/use-backups", () => ({
	useTriggerBackup: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/use-host-actions", () => ({
	useHostAction: () => ({ mutate: vi.fn(), isPending: false }),
}));

const appFixture = {
	id: "app1",
	name: "caddy.service",
	source: "systemd",
	status: "running",
} as HostAppRecord;

describe("HostActionsMenu", () => {
	it("shows design-system tooltip on disabled trigger when server is offline", async () => {
		const user = userEvent.setup();
		render(
			<TooltipProvider>
				<HostActionsMenu serverID="srv1" app={appFixture} serverOnline={false} />
			</TooltipProvider>,
		);

		const trigger = screen.getByRole("button", { name: "Actions" });
		expect(trigger).toBeDisabled();
		expect(trigger).not.toHaveAttribute("title");

		await user.hover(trigger.parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe("Server is offline");
	});
});
