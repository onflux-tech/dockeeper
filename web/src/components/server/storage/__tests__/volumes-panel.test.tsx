import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { VolumeRow } from "@/lib/storage-view";
import { VolumesPanel } from "../volumes-panel";

const anonymous = "4f1c9e2a7b3d".padEnd(64, "0");

const volume = (name: string, extra: Record<string, unknown> = {}) =>
	({ id: name, name, driver: "local", size: 0, labels: {}, ...extra }) as never;

const container = (name: string, status = "running") => ({ id: name, name, status }) as never;

const policy = { id: "p1", schedule: "0 3 * * *" } as never;

const rows: VolumeRow[] = [
	{
		volume: volume("data_pgdata", { labels: { "com.docker.compose.project": "data" } }),
		users: [container("postgres-main")],
		used: true,
		running: true,
		backup: {
			kind: "failed",
			policy,
			schedule: "0 3 * * *",
			at: new Date(Date.now() - 12 * 60_000).toISOString(),
			error: "S3 upload timed out",
		},
	},
	{
		volume: volume("prod-uploads"),
		users: [container("api-web-1"), container("api-web-2")],
		used: true,
		running: true,
		backup: {
			kind: "scheduled",
			policy,
			schedule: "30 18 * * *",
			lastAt: new Date(Date.now() - 22 * 3_600_000).toISOString(),
			lastSize: 4.6 * 1024 ** 3,
		},
	},
	{
		volume: volume("n8n_data"),
		users: [container("n8n-main")],
		used: true,
		running: true,
		backup: { kind: "add" },
	},
	{
		volume: volume("legacy_portal_data"),
		users: [container("portal-web", "exited")],
		used: true,
		running: false,
		backup: { kind: "none" },
	},
	{
		volume: volume(anonymous),
		users: [],
		used: false,
		running: false,
		backup: { kind: "none" },
	},
];

function renderPanel(extra: Partial<React.ComponentProps<typeof VolumesPanel>> = {}) {
	const handlers = {
		onNewVolume: vi.fn(),
		onAddBackup: vi.fn(),
		onRetryBackup: vi.fn(),
		onInspect: vi.fn(),
		onRemove: vi.fn(),
	};
	render(<VolumesPanel rows={rows} {...handlers} {...extra} />);
	return handlers;
}

const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

describe("VolumesPanel", () => {
	it("keeps the backup column and says why its state is unknown", () => {
		const [first] = rows;
		renderPanel({
			rows: [{ ...first!, backup: { kind: "unknown", reason: "Missing backups.view" } }],
		});

		expect(screen.getByText("Backup")).toBeInTheDocument();
		expect(screen.getByTitle("Missing backups.view")).toHaveTextContent("—");
		expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
		expect(screen.queryByText("Add backup")).not.toBeInTheDocument();
	});

	it("says the history is unavailable instead of no run yet", () => {
		const [, second] = rows;
		renderPanel({
			rows: [
				{
					...second!,
					backup: {
						kind: "scheduled",
						policy,
						schedule: "30 18 * * *",
						lastAt: "",
						lastSize: 0,
						unknownHistory: true,
					},
				},
			],
		});

		expect(screen.getByText("history unavailable")).toBeInTheDocument();
		expect(screen.queryByText("no run yet")).not.toBeInTheDocument();
	});

	it("names what couldn't load and retries it", async () => {
		const user = userEvent.setup();
		const onRetry = vi.fn();
		renderPanel({ notice: "Couldn't load containers", onRetry });

		const status = screen.getByRole("status");
		expect(status).toHaveTextContent("Couldn't load containers");
		expect(
			status.compareDocumentPosition(screen.getByText("prod-uploads")) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		await user.click(within(status).getByRole("button", { name: "Retry" }));
		expect(onRetry).toHaveBeenCalled();
	});

	it("does not count volumes that failed to load", () => {
		renderPanel({ rows: [], error: "Something went wrong." });

		expect(screen.getByRole("button", { name: /^All/ })).toHaveTextContent(/^All$/);
	});

	it("shows who uses each volume and how it is backed up", async () => {
		const user = userEvent.setup();
		const handlers = renderPanel();

		expect(within(row("data_pgdata")).getByText("local · stack data")).toBeInTheDocument();
		expect(within(row("data_pgdata")).getByText("Failed 12 min ago")).toBeInTheDocument();
		expect(
			within(row("data_pgdata")).getByText("daily 03:00 · S3 upload timed out"),
		).toBeInTheDocument();
		expect(within(row("prod-uploads")).getByText("+1")).toBeInTheDocument();
		expect(within(row("prod-uploads")).getByText("Daily 18:30")).toBeInTheDocument();
		expect(within(row("prod-uploads")).getByText("last 4.6 GB · 22h ago")).toBeInTheDocument();
		expect(within(row("legacy_portal_data")).getByText("exited")).toBeInTheDocument();
		expect(within(row("4f1c9e2a7b3d")).getByText("Unused")).toBeInTheDocument();

		await user.click(within(row("data_pgdata")).getByRole("button", { name: "Retry" }));
		await user.click(within(row("n8n_data")).getByRole("button", { name: "Add backup" }));
		await user.click(screen.getByRole("button", { name: "Inspect 4f1c9e2a7b3d" }));
		await user.click(screen.getByRole("button", { name: "Remove 4f1c9e2a7b3d" }));

		expect(handlers.onRetryBackup).toHaveBeenCalledWith("p1");
		expect(handlers.onAddBackup).toHaveBeenCalledWith("n8n_data");
		expect(handlers.onInspect).toHaveBeenCalledWith(rows[4]);
		expect(handlers.onRemove).toHaveBeenCalledWith(rows[4]);
		expect(screen.queryByRole("button", { name: "Remove n8n_data" })).not.toBeInTheDocument();
	});

	it("filters by use and by name", async () => {
		const user = userEvent.setup();
		renderPanel();

		expect(screen.getByRole("button", { name: "All 5" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "In use 4" })).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Unused 1" }));
		expect(screen.getAllByRole("listitem")).toHaveLength(1);

		await user.click(screen.getByRole("button", { name: "All 5" }));
		await user.type(screen.getByRole("textbox", { name: "Filter volumes" }), "pg");
		expect(screen.getAllByRole("listitem")).toHaveLength(1);
		await user.type(screen.getByRole("textbox", { name: "Filter volumes" }), "zz");
		expect(screen.getByText("No volumes match")).toBeInTheDocument();
	});

	it("shows ten volumes until asked for all", async () => {
		const user = userEvent.setup();
		const many = Array.from({ length: 12 }, (_, i) => ({ ...rows[2], volume: volume(`v${i}`) }));
		renderPanel({ rows: many as VolumeRow[] });

		expect(screen.getAllByRole("listitem")).toHaveLength(10);
		await user.click(screen.getByRole("button", { name: "Show all 12" }));
		expect(screen.getAllByRole("listitem")).toHaveLength(12);
		expect(
			screen.getByText(
				"Sizes cover local volumes only. Backup sizes come from the last successful run.",
			),
		).toBeInTheDocument();
	});

	it("keeps the size readable when the origin is cut and lines the columns up", () => {
		const sized = rows.map((item, index) =>
			index === 0 ? { ...item, volume: { ...item.volume, size: 3.2 * 1024 ** 3 } as never } : item,
		);
		renderPanel({ rows: sized });

		expect(within(row("data_pgdata")).getByText("local · stack data")).toHaveClass("truncate");
		expect(within(row("data_pgdata")).getByText("· 3.2 GB")).toHaveClass("shrink-0");
		const template = "md:grid-cols-[minmax(200px,1fr)_minmax(0,196px)_minmax(0,236px)_76px]";
		expect(row("data_pgdata")).toHaveClass(template);
		expect(row("prod-uploads")).toHaveClass(template);
		expect(screen.getByRole("button", { name: "Inspect data_pgdata" }).parentElement).toHaveClass(
			"[@media(hover:hover)]:absolute",
		);
		expect(
			screen.getByRole("button", { name: "Inspect prod-uploads" }).parentElement,
		).not.toHaveClass("[@media(hover:hover)]:absolute");
	});

	it("hides what the user cannot do", () => {
		renderPanel({
			onNewVolume: undefined,
			onAddBackup: undefined,
			onRetryBackup: undefined,
			onRemove: undefined,
		});

		expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "New volume" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Remove 4f1c9e2a7b3d" })).not.toBeInTheDocument();
	});
});
