import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SetupStep } from "@/lib/overview";
import { SetupChecklist } from "../setup-checklist";

const steps: SetupStep[] = [
	{
		id: "server",
		title: "Connect a server",
		description: "Everything else builds on it",
		summary: "",
		href: "/servers/create",
		capabilities: ["servers.manage"],
		status: "done",
	},
	{
		id: "channel",
		title: "Add a notification channel",
		description: "Slack, Discord, Telegram, email and more",
		summary: "",
		href: "/alerts",
		capabilities: ["notifications.manage", "alerts.view"],
		status: "pending",
	},
	{
		id: "team",
		title: "Invite your team",
		description: "Add users and pick their groups",
		summary: "",
		href: "/users",
		capabilities: ["users.manage"],
		status: "done",
	},
	{
		id: "alerts",
		title: "Create alert rules",
		description: "After a server is connected",
		summary: "",
		href: "/alerts",
		capabilities: ["alerts.manage"],
		status: "done",
	},
	{
		id: "backups",
		title: "Schedule backups",
		description: "Needs a server and backup storage",
		summary: "",
		href: "/backups",
		capabilities: ["backups.manage"],
		status: "pending",
	},
];

vi.mock("@/hooks/use-permissions", () => ({
	useCapabilities: vi.fn(() => [
		"servers.manage",
		"notifications.manage",
		"alerts.view",
		"users.manage",
		"alerts.manage",
		"backups.manage",
	]),
	useIsSuperuser: vi.fn(() => false),
	hasCapability: vi.fn(() => true),
}));

function renderChecklist(overrides: Partial<React.ComponentProps<typeof SetupChecklist>> = {}) {
	render(
		<MemoryRouter>
			<SetupChecklist steps={steps} firstRun={false} pending={false} {...overrides} />
		</MemoryRouter>,
	);
}

describe("SetupChecklist", () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it("shows a skeleton while pending", () => {
		const { container } = render(
			<MemoryRouter>
				<SetupChecklist steps={[]} firstRun={false} pending />
			</MemoryRouter>,
		);

		expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
	});

	it("shows the progress, done summary and next step", () => {
		renderChecklist();

		expect(screen.getByText("Finish setting up your fleet")).toBeInTheDocument();
		expect(screen.getByText("3 of 5")).toBeInTheDocument();
		expect(screen.getByText("Servers, alert rules and team are set up")).toBeInTheDocument();
		expect(screen.getByText("Add a notification channel")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /Add a notification channel/ })).toHaveAttribute(
			"href",
			"/alerts",
		);
	});

	it("uses the first-run title", () => {
		renderChecklist({ firstRun: true });
		expect(screen.getByText("Set up Dockeeper")).toBeInTheDocument();
	});

	it("marks unknown steps without a link", () => {
		renderChecklist({
			steps: [
				{ ...steps[0], status: "pending" },
				{ ...steps[1], status: "unknown" },
				steps[2],
				steps[3],
				steps[4],
			],
		});

		expect(screen.getByText("Couldn't check")).toBeInTheDocument();
		expect(
			screen.queryByRole("link", { name: /Add a notification channel/ }),
		).not.toBeInTheDocument();
	});

	it("dismisses and persists", async () => {
		const user = userEvent.setup();
		const { unmount } = render(
			<MemoryRouter>
				<SetupChecklist steps={steps} firstRun={false} pending={false} />
			</MemoryRouter>,
		);

		await user.click(screen.getByRole("button", { name: "Dismiss setup" }));
		expect(localStorage.getItem("dk-overview-setup-dismissed")).toBe("1");
		unmount();

		renderChecklist();
		expect(screen.queryByText("Finish setting up your fleet")).not.toBeInTheDocument();
	});

	it("hides when everything is done", () => {
		renderChecklist({ steps: steps.map((step) => ({ ...step, status: "done" })) });

		expect(screen.queryByText("Finish setting up your fleet")).not.toBeInTheDocument();
	});

	it("requires both capabilities for the channel link", async () => {
		const { useCapabilities } = await import("@/hooks/use-permissions");
		vi.mocked(useCapabilities).mockReturnValue([
			"servers.manage",
			"notifications.manage",
			"users.manage",
			"backups.manage",
		]);

		renderChecklist();

		expect(
			screen.queryByRole("link", { name: /Add a notification channel/ }),
		).not.toBeInTheDocument();
	});
});
