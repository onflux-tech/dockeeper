import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { AttentionItem } from "@/lib/overview";
import { NeedsAttention } from "../needs-attention";

const backupItem: AttentionItem = {
	id: "backup-b1",
	kind: "backup",
	title: "Backup failed · data",
	meta: "alpha · s3 timeout · 30m ago",
	timestamp: "2026-11-30T11:30:00Z",
	href: "/backups?server=s1",
	hrefKind: "backups",
	policyId: "p1",
	serverId: "s1",
};

const healthItem: AttentionItem = {
	id: "health-h1",
	kind: "health",
	title: "Health check failing · API health",
	meta: "alpha · 3 failed checks · auto-restart is off",
	timestamp: "2026-11-30T11:55:00Z",
	href: "/health-checks?server=s1",
	hrefKind: "health",
	serverId: "s1",
};

const alertServerItem: AttentionItem = {
	id: "alert-a1",
	kind: "alert",
	title: "High CPU on alpha",
	meta: "Alert rule firing · 2m ago",
	timestamp: "2026-11-30T11:58:00Z",
	href: "/servers/s1",
	hrefKind: "server",
	serverId: "s1",
};

const alertItem: AttentionItem = {
	id: "alert-a2",
	kind: "alert",
	title: "Event rule",
	meta: "Alert rule firing · 4m ago",
	timestamp: "2026-11-30T11:56:00Z",
	href: "/alerts",
	hrefKind: "alerts",
};

function renderNeeds(overrides: Partial<React.ComponentProps<typeof NeedsAttention>> = {}) {
	const props = {
		items: [] as AttentionItem[],
		pending: false,
		error: false,
		failures: [],
		alertRulesActive: 4,
		healthyChecks: 6,
		canManageBackups: true,
		canViewBackups: true,
		canViewHealth: true,
		canViewServers: true,
		canViewAlerts: true,
		backupPending: false,
		onBackupNow: vi.fn(),
		onRetry: vi.fn(),
		...overrides,
	};
	render(
		<MemoryRouter>
			<NeedsAttention {...props} />
		</MemoryRouter>,
	);
	return props;
}

describe("NeedsAttention", () => {
	it("shows a loading state", () => {
		renderNeeds({ pending: true });
		expect(screen.getByRole("status")).toBeInTheDocument();
	});

	it("shows the all clear state", () => {
		renderNeeds();

		expect(screen.getByText("All clear")).toBeInTheDocument();
		expect(
			screen.getByText("No firing alerts, failing health checks or failed backups right now."),
		).toBeInTheDocument();
		expect(screen.getByText("4 alert rules active · 6 health checks healthy")).toBeInTheDocument();
		expect(document.querySelector(".lucide-circle-check")).not.toBeNull();
	});

	it("renders an item and triggers the backup", async () => {
		const user = userEvent.setup();
		const props = renderNeeds({ items: [backupItem] });

		expect(screen.getByText("Backup failed · data")).toBeInTheDocument();
		expect(screen.getByText("alpha · s3 timeout · 30m ago")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "View error" })).toHaveAttribute(
			"href",
			"/backups?server=s1",
		);

		await user.click(screen.getByRole("button", { name: "Back up now" }));
		expect(props.onBackupNow).toHaveBeenCalledWith("p1");
	});

	it("shows the partial banner with retry", async () => {
		const user = userEvent.setup();
		const props = renderNeeds({
			items: [healthItem],
			failures: [{ source: "alerts", message: "Alert rules couldn't be checked" }],
		});

		expect(screen.getByText("Alert rules couldn't be checked")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(props.onRetry).toHaveBeenCalled();
	});

	it("shows the error state with retry", async () => {
		const user = userEvent.setup();
		const props = renderNeeds({ error: true });

		expect(screen.getByRole("alert")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(props.onRetry).toHaveBeenCalled();
	});

	it("renders only the first four items", () => {
		const items = Array.from({ length: 5 }, (_, index) => ({
			...backupItem,
			id: `item-${index}`,
			title: `Item ${index + 1}`,
		}));
		renderNeeds({ items });

		expect(screen.getByText("Item 1")).toBeInTheDocument();
		expect(screen.getByText("Item 4")).toBeInTheDocument();
		expect(screen.queryByText("Item 5")).not.toBeInTheDocument();
		const header = screen.getByRole("heading", { name: "Needs attention" }).parentElement;
		expect(within(header as HTMLElement).getByText("4")).toBeInTheDocument();
	});

	it("gates the actions by capability", () => {
		renderNeeds({
			items: [alertServerItem],
			canManageBackups: false,
			canViewBackups: false,
			canViewHealth: false,
			canViewServers: false,
			canViewAlerts: false,
		});

		expect(screen.queryByRole("link", { name: "All alerts" })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: "Open server" })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: "View alerts" })).not.toBeInTheDocument();
	});

	it("falls back to the alerts page for a server alert", () => {
		renderNeeds({ items: [alertServerItem], canViewServers: false });

		expect(screen.getByRole("link", { name: "View alerts" })).toHaveAttribute("href", "/alerts");
	});

	it("hides the backup and health actions without their capabilities", () => {
		renderNeeds({
			items: [backupItem, healthItem],
			canManageBackups: false,
			canViewBackups: false,
			canViewHealth: false,
		});

		expect(screen.queryByRole("button", { name: "Back up now" })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: "View error" })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: "View checks" })).not.toBeInTheDocument();
	});

	it("links the non-server alert to alerts", () => {
		renderNeeds({ items: [alertItem] });

		expect(screen.getByRole("link", { name: "View alerts" })).toHaveAttribute("href", "/alerts");
	});
});
