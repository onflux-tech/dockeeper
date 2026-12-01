import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpNextItem } from "@/lib/overview";
import { UpNext } from "../up-next";

const backupItem: UpNextItem = {
	id: "policy-p1",
	kind: "backup",
	title: "data backup",
	meta: "alpha · Daily at 02:00 · keeps 7 days",
	at: new Date(2026, 10, 30, 20, 0),
	clock: "20:00",
	eta: "1h 48m",
	policyId: "p1",
	serverId: "s1",
};

const blackoutItem: UpNextItem = {
	id: "blackout-w1",
	kind: "blackout",
	title: "Nightly maintenance",
	meta: "All servers · alerts muted",
	at: new Date(2026, 11, 1, 2, 0),
	clock: "02:00",
	eta: "5h 20m",
};

const weekItem: UpNextItem = {
	id: "policy-p2",
	kind: "backup",
	title: "logs backup",
	meta: "alpha · Weekly on Sunday · keeps 14 days",
	at: new Date(2026, 11, 2, 10, 0),
	clock: "10:00",
	eta: "2d 1h",
	policyId: "p2",
	serverId: "s1",
};

function renderUpNext(overrides: Partial<React.ComponentProps<typeof UpNext>> = {}) {
	const props = {
		items: [backupItem, blackoutItem, weekItem],
		pending: false,
		error: false,
		failures: [],
		invalidSchedules: 0,
		canManageBackups: true,
		onBackupNow: vi.fn(),
		backupPending: false,
		onRetry: vi.fn(),
		...overrides,
	};
	render(
		<MemoryRouter>
			<UpNext {...props} />
		</MemoryRouter>,
	);
	return props;
}

describe("UpNext", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 10, 30, 18, 12));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("groups the items and renders the schedule", () => {
		renderUpNext();

		expect(screen.getByText("TODAY")).toBeInTheDocument();
		expect(screen.getByText("TONIGHT")).toBeInTheDocument();
		expect(screen.getByText("THIS WEEK")).toBeInTheDocument();
		expect(screen.getByText("data backup")).toBeInTheDocument();
		expect(screen.getByText("20:00")).toBeInTheDocument();
		expect(screen.getByText("1h48m")).toBeInTheDocument();
		expect(screen.getByText("alpha · Daily at 02:00 · keeps 7 days")).toBeInTheDocument();
	});

	it("marks a failed backup in the ruler", () => {
		renderUpNext({ items: [{ ...backupItem, failed: true }] });

		expect(screen.getByTitle("data backup")).toHaveClass("outline-destructive");
	});

	it("offers Back up now and Edit on the first backup", async () => {
		const user = userEvent.setup();
		const props = renderUpNext();

		await user.click(screen.getByRole("button", { name: "Back up now" }));
		expect(props.onBackupNow).toHaveBeenCalledWith("p1");
		expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute(
			"href",
			"/backups?server=s1",
		);
	});

	it("shows the empty state without auto-update", () => {
		renderUpNext({ items: [] });

		expect(screen.getByText("Nothing scheduled")).toBeInTheDocument();
		expect(
			screen.getByText("No backup schedules or maintenance windows in the next 7 days."),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "Schedule backups" })).toHaveAttribute(
			"href",
			"/backups",
		);
		expect(screen.queryByText(/auto-update/i)).not.toBeInTheDocument();
		expect(document.querySelector(".lucide-calendar-clock")).not.toBeNull();
	});

	it("shows the partial banner and retry", async () => {
		const user = userEvent.setup();
		const props = renderUpNext({
			items: [],
			failures: [{ source: "policies", message: "Backup schedules couldn't be checked" }],
		});

		expect(screen.getByText("Backup schedules couldn't be checked")).toBeInTheDocument();
		expect(screen.queryByText("Nothing scheduled")).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(props.onRetry).toHaveBeenCalled();
	});

	it("shows the error state with retry", async () => {
		const user = userEvent.setup();
		const props = renderUpNext({ error: true });

		expect(screen.getByRole("alert")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(props.onRetry).toHaveBeenCalled();
	});

	it("warns about invalid schedules", () => {
		renderUpNext({ invalidSchedules: 2 });

		expect(screen.getByText("2 schedules couldn't be read")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "View backups" })).toHaveAttribute("href", "/backups");
	});

	it("hides the backup actions without backups.manage", () => {
		renderUpNext({ canManageBackups: false });

		expect(screen.queryByRole("button", { name: "Back up now" })).not.toBeInTheDocument();
		expect(screen.queryByRole("link", { name: "Edit" })).not.toBeInTheDocument();
	});
});
