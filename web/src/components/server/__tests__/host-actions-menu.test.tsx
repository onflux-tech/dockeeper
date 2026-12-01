import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { HostAppRecord } from "@/types/pocketbase";
import { HostActionsMenu } from "../host-actions-menu";

const mocks = vi.hoisted(() => ({
	policies: [] as unknown[],
	triggerMutate: vi.fn(),
	hostActionMutate: vi.fn(),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
}));
vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({ data: { items: mocks.policies } }),
}));
vi.mock("@/hooks/use-backups", () => ({
	useTriggerBackup: () => ({ mutate: mocks.triggerMutate, isPending: false }),
}));
vi.mock("@/hooks/use-host-actions", () => ({
	useHostAction: () => ({ mutate: mocks.hostActionMutate, isPending: false }),
}));

const appFixture = {
	id: "app1",
	name: "caddy.service",
	source: "systemd",
	status: "running",
} as HostAppRecord;

describe("HostActionsMenu", () => {
	beforeEach(() => {
		mocks.policies = [];
		mocks.triggerMutate.mockClear();
		mocks.hostActionMutate.mockClear();
	});

	it("asks for confirmation before stopping an app and dispatches the action", async () => {
		const user = userEvent.setup();
		render(
			<TooltipProvider>
				<HostActionsMenu serverID="srv1" app={appFixture} serverOnline />
			</TooltipProvider>,
		);

		await user.click(screen.getByRole("button", { name: "Actions" }));
		await user.click(await screen.findByText("Stop"));

		expect(
			await screen.findByRole("heading", { name: /stop caddy\.service/i }),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Stop" }));
		expect(mocks.hostActionMutate).toHaveBeenCalledWith({
			serverID: "srv1",
			source: "systemd",
			name: "caddy.service",
			action: "stop",
		});
	});

	it("disables the menu when the server state is omitted", () => {
		render(
			<TooltipProvider>
				<HostActionsMenu serverID="srv1" app={appFixture} />
			</TooltipProvider>,
		);

		expect(screen.getByRole("button", { name: "Actions" })).toBeDisabled();
	});

	it("disables the menu for process apps", async () => {
		const user = userEvent.setup();
		render(
			<TooltipProvider>
				<HostActionsMenu serverID="srv1" app={{ ...appFixture, source: "process" }} serverOnline />
			</TooltipProvider>,
		);

		const trigger = screen.getByRole("button", { name: "Actions" });
		expect(trigger).toBeDisabled();

		await user.hover(trigger.parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe(
			"Actions available for systemd and PM2 apps",
		);
	});

	it("triggers a backup when a policy exists", async () => {
		mocks.policies = [
			{
				id: "pol1",
				target_type: "host_app",
				app_source: "systemd",
				app_name: "caddy.service",
			},
		];
		const user = userEvent.setup();
		render(
			<TooltipProvider>
				<HostActionsMenu serverID="srv1" app={appFixture} serverOnline />
			</TooltipProvider>,
		);

		await user.click(screen.getByRole("button", { name: "Actions" }));
		await user.click(await screen.findByText("Back up now"));

		expect(mocks.triggerMutate).toHaveBeenCalledWith("pol1");
	});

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
