import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ProcessesTab } from "../processes-tab";

const mocks = vi.hoisted(() => ({ mutate: vi.fn(), manage: true }));

vi.mock("@/hooks/use-permissions", () => ({ useHasCapability: () => mocks.manage }));
vi.mock("@/hooks/use-host-actions", () => ({
	useHostAction: () => ({ mutate: mocks.mutate, isPending: false }),
}));

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const seen = new Date(Date.now() - 6_000).toISOString();

const process = (pid: number, name: string, cpu: number, mem: number, threads = 1) => ({
	id: `p${pid}`,
	server: "s1",
	pid,
	name,
	app: "",
	cpu_percent: cpu,
	mem_bytes: mem,
	threads,
	last_seen: seen,
});

const processes = [
	process(2716902, "postgres", 1.8, 4.2 * GB),
	process(1184, "dockerd", 0.9, 1 * GB, 96),
	process(3518842, "node", 0.3, 96 * MB, 11),
	process(2211, "python3", 0.2, 54 * MB, 4),
	...Array.from({ length: 14 }, (_, i) => process(100 + i, "worker", 0.1, MB)),
] as never[];

const apps = [
	{ id: "a1", server: "s1", name: "webhook-relay", source: "pm2", pids: [3518842] },
	{ id: "a2", server: "s1", name: "docker.service", source: "systemd", pids: [1184] },
	{ id: "a3", server: "s1", name: "backup-exporter", source: "process", pids: [2211] },
] as never[];

const server = {
	id: "s1",
	name: "TakeFlow PROD",
	mem_total: 125.7 * GB,
	last_seen: seen,
} as never;

function renderTab(extra: Partial<React.ComponentProps<typeof ProcessesTab>> = {}) {
	const onOpenApp = vi.fn();
	render(
		<TooltipProvider>
			<ProcessesTab
				server={server}
				processes={processes}
				apps={apps}
				isOffline={false}
				onOpenApp={onOpenApp}
				{...extra}
			/>
		</TooltipProvider>,
	);
	return { onOpenApp };
}

const rows = () => within(screen.getByRole("list", { name: "Processes" })).getAllByRole("listitem");

describe("ProcessesTab", () => {
	it("narrows the columns by the table width so names stay readable", () => {
		renderTab();

		const item = within(screen.getByRole("list", { name: "Processes" })).getAllByRole(
			"listitem",
		)[0];
		expect(item).toHaveClass(
			"md:grid-cols-[56px_minmax(120px,1fr)_minmax(0,130px)_64px_96px_52px_60px]",
			"@min-[760px]:grid-cols-[64px_minmax(0,1fr)_168px_72px_120px_56px_64px]",
		);
		expect(item?.closest(".\\@container")).not.toBeNull();
	});

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.manage = true;
	});

	it("lists the busiest processes with their apps and host share", async () => {
		const user = userEvent.setup();
		renderTab();

		expect(rows()).toHaveLength(15);
		expect(rows()[0]).toHaveTextContent("postgres");
		expect(rows()[0]).toHaveTextContent("1.8%");
		expect(rows()[0]).toHaveTextContent("4.2 GB");
		expect(rows()[0]).toHaveTextContent("3.3%");
		expect(rows()[1]).toHaveTextContent("docker.service");
		expect(screen.getByText("Showing 15 of 18")).toBeInTheDocument();
		expect(screen.getByText(/^Updated \ds ago · agent reports every 15 s$/)).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Show all 18" }));

		expect(rows()).toHaveLength(18);
	});

	it("filters by segment and text", async () => {
		const user = userEvent.setup();
		renderTab();

		expect(screen.getByRole("button", { name: "In an app 3" })).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "In an app 3" }));
		expect(rows()).toHaveLength(3);

		await user.click(screen.getByRole("button", { name: "All 18" }));
		await user.keyboard("/");
		const filter = screen.getByRole("textbox", { name: "Filter by name or unit" });
		expect(filter).toHaveFocus();
		await user.type(filter, "webhook");
		expect(rows()).toHaveLength(1);
		await user.type(filter, "zzz");
		expect(screen.getByText("No processes match")).toBeInTheDocument();
	});

	it("sorts from the menu", async () => {
		const user = userEvent.setup();
		renderTab();

		expect(screen.getByRole("button", { name: "Sort: CPU avg" })).toHaveClass(
			"data-[state=open]:border-primary",
		);
		await user.click(screen.getByRole("button", { name: "Sort: CPU avg" }));
		expect(screen.getByText("Sort by")).toBeInTheDocument();
		expect(screen.getByRole("menuitemradio", { name: "CPU avg" })).toHaveClass(
			"bg-white/5",
			"pl-2.5",
			"[&>span:first-child]:hidden",
		);
		expect(screen.getByRole("menuitemradio", { name: "Memory" })).not.toHaveClass("bg-white/5");
		await user.click(screen.getByRole("menuitemradio", { name: "Threads" }));

		expect(rows()[0]).toHaveTextContent("dockerd");
		expect(screen.getByRole("button", { name: "Sort: Threads" })).toBeInTheDocument();
	});

	it("restarts only systemd and PM2 apps after confirming", async () => {
		const user = userEvent.setup();
		const { onOpenApp } = renderTab();

		expect(
			screen.queryByRole("button", { name: "Restart backup-exporter" }),
		).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Open backup-exporter" }));
		expect(onOpenApp).toHaveBeenCalledWith(apps[2]);

		await user.click(screen.getByRole("button", { name: "Restart webhook-relay" }));
		const dialog = screen.getByRole("dialog", { name: "Restart webhook-relay?" });
		expect(within(dialog).getByText("PM2 · TakeFlow PROD")).toBeInTheDocument();
		await user.click(within(dialog).getByRole("button", { name: "Restart webhook-relay" }));

		expect(mocks.mutate).toHaveBeenCalledWith({
			serverID: "s1",
			source: "pm2",
			name: "webhook-relay",
			action: "restart",
		});
	});

	it("has no restart without manage rights or while offline", () => {
		mocks.manage = false;
		renderTab();

		expect(screen.queryByRole("button", { name: /^Restart/ })).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Open webhook-relay" })).toBeInTheDocument();
	});

	it("filters by the exact name picked in the panel", async () => {
		const user = userEvent.setup();
		renderTab({
			processes: [process(1, "node", 1, 10 * MB), process(2, "node_exporter", 1, MB)] as never[],
		});

		await user.click(
			within(screen.getByRole("region", { name: "By process name" })).getByRole("button", {
				name: /^node(?!_)/,
			}),
		);

		expect(rows()).toHaveLength(1);
		await user.type(screen.getByRole("textbox", { name: "Filter by name or unit" }), "_");
		expect(rows()).toHaveLength(1);
		expect(rows()[0]).toHaveTextContent("node_exporter");
	});

	it("keeps memory on one line and paints the app of the hovered row", () => {
		renderTab();

		const row = rows()[1] as HTMLElement;
		for (const link of within(row).getAllByRole("button", { name: "docker.service" })) {
			expect(link).toHaveClass("group-hover:text-primary");
		}
		expect(rows()[0]).toHaveClass("grid-cols-[minmax(0,1fr)_48px_92px_60px]");
	});

	it("filters from the name panel and switches its metric", async () => {
		const user = userEvent.setup();
		renderTab();
		const panel = screen.getByRole("region", { name: "By process name" });

		expect(
			within(panel).getByText("Sum of RSS across these 18 processes. Click a name to filter."),
		).toBeInTheDocument();
		expect(within(panel).getByText("×14")).toBeInTheDocument();
		await user.click(within(panel).getByRole("button", { name: /^postgres/ }));
		expect(rows()).toHaveLength(1);

		await user.click(within(panel).getByRole("button", { name: "CPU avg" }));
		expect(within(panel).getByText("1.8%")).toBeInTheDocument();
		expect(
			screen.getByText("Resident set size, as a share of the host's 125.7 GB."),
		).toBeInTheDocument();
	});
});
