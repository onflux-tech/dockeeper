import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ServerRecord } from "@/types/pocketbase";
import { ServerHeader } from "../server-header";

const mocks = vi.hoisted(() => ({
	canManageSettings: true,
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) =>
		capability === "settings.manage" ? mocks.canManageSettings : true,
}));

vi.mock("../server-switcher", () => ({
	ServerSwitcher: ({ server }: { server: ServerRecord }) => <h1>{server.name}</h1>,
}));

vi.mock("../server-new-menu", () => ({
	ServerNewMenu: () => <button type="button">New</button>,
}));

vi.mock("../server-actions-menu", () => ({
	ServerActionsMenu: () => <button type="button">Server actions</button>,
}));

const baseServer = {
	id: "srv1",
	name: "TakeFlow PROD",
	hostname: "prod-1",
	ip_address: "10.0.4.21",
	os: "linux",
	arch: "amd64",
	docker_version: "27.3.1",
	agent_version: "v0.10.0",
	orchestrator: "docker",
	status: "online",
	uptime_seconds: 510 * 86_400,
	tags: ["prod", "eu-west"],
	last_seen: "2026-11-30T14:02:00.000Z",
} as unknown as ServerRecord;

function renderHeader(server: ServerRecord, agentTargetVersion?: string, onUpdateAgent = vi.fn()) {
	return render(
		<MemoryRouter>
			<TooltipProvider>
				<ServerHeader
					server={server}
					agentTargetVersion={agentTargetVersion}
					onUpdateAgent={onUpdateAgent}
				/>
			</TooltipProvider>
		</MemoryRouter>,
	);
}

describe("ServerHeader", () => {
	beforeEach(() => {
		mocks.canManageSettings = true;
	});

	it("shows name, status, read-only tags, specs without v prefix and actions", () => {
		renderHeader(baseServer, "v0.11.0");

		expect(screen.getByRole("heading", { level: 1, name: "TakeFlow PROD" })).toBeInTheDocument();
		expect(screen.getByText("Online")).toBeInTheDocument();
		expect(screen.getByText("prod")).toBeInTheDocument();
		expect(screen.getByText("eu-west")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Tag/ })).toBeNull();
		expect(
			screen.getByText("linux/amd64 · Docker 27.3.1 · agent 0.10.0 · 10.0.4.21 · up 510d"),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Update agent to 0.11.0" })).toBeEnabled();
	});

	it("hides the update button when settings.manage is missing", () => {
		mocks.canManageSettings = false;
		renderHeader(baseServer, "0.11.0");

		expect(screen.queryByRole("button", { name: /Update agent/ })).toBeNull();
	});

	it("disables the update button with tooltip and shows last seen when offline", async () => {
		const user = userEvent.setup();
		renderHeader({ ...baseServer, status: "offline" }, "0.11.0");

		expect(screen.getByText("Offline")).toBeInTheDocument();
		expect(screen.getByText(/last seen/)).toBeInTheDocument();

		const updateBtn = screen.getByRole("button", { name: "Update agent to 0.11.0" });
		expect(updateBtn).toBeDisabled();

		await user.hover(updateBtn.parentElement as HTMLElement);
		expect((await screen.findByRole("tooltip")).textContent).toBe("Server is offline");
	});
});
