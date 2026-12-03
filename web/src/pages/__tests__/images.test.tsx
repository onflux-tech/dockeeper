import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useCleanupStore } from "@/stores/cleanup-store";
import { usePullStore } from "@/stores/pull-store";
import ImagesPage from "../images";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const mocks = vi.hoisted(() => ({
	images: undefined as unknown[] | undefined,
	servers: undefined as unknown[] | undefined,
	polling: false,
	isError: false,
	manage: true,
	prune: vi.fn(),
	refetch: vi.fn(),
	startRemove: vi.fn(),
}));

vi.mock("@/hooks/use-images", () => ({
	useImagesList: () => ({
		data: mocks.images,
		isPending: mocks.polling || (mocks.images === undefined && !mocks.isError),
		isFetched: mocks.polling,
		isError: mocks.isError,
		failureCount: mocks.isError ? 2 : 0,
		dataUpdatedAt: new Date("2026-12-02T14:02:00").getTime(),
		refetch: mocks.refetch,
	}),
	useImageRemove: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: mocks.servers, isPending: mocks.servers === undefined }),
}));
vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => mocks.manage || !capability.endsWith(".manage"),
}));
vi.mock("@/hooks/use-realtime", () => ({ useRealtime: () => {} }));
vi.mock("@/hooks/use-containers", () => ({
	useContainerSummary: () => ({ data: { total: 428 } }),
}));
vi.mock("@/hooks/use-host-inventory", () => ({
	useHostAppSummary: () => ({ data: { total: 90 } }),
}));
vi.mock("@/hooks/use-health-checks", () => ({ useHealthChecks: () => ({ data: [] }) }));
vi.mock("@/hooks/use-backups", () => ({ useBackupPolicies: () => ({ data: [] }) }));
vi.mock("@/components/images/prune-dialog", () => ({
	PruneDialog: (props: { open: boolean; serverIDs: string[] }) => {
		if (props.open) mocks.prune(props.serverIDs);
		return null;
	},
}));

const image = (id: string, server: string, tag: string, size: number, extra = {}) => ({
	id,
	server,
	image_id: `${id}`.padEnd(12, "0"),
	tags: tag ? [tag] : [],
	size,
	in_use: false,
	containers: 0,
	image_created_at: new Date(Date.now() - 20 * 86_400_000).toISOString(),
	created_at: "",
	...extra,
});

const servers = [
	{ id: "s1", name: "TakeFlow PROD", status: "online", orchestrator: "docker" },
	{ id: "s2", name: "TakeFlow DEV", status: "online", orchestrator: "docker" },
];

const images = [
	image("a", "s1", "n8nio/n8n:1.64", 1.1 * GB, { in_use: true, containers: 1 }),
	image("b", "s1", "n8nio/n8n:1.58", GB),
	image("c", "s2", "mysql:8.0", 573 * MB),
	image("d", "s2", "", 100 * MB),
];

function Location() {
	return <output data-testid="location">{useLocation().search}</output>;
}

function renderPage(entry = "/images") {
	return render(
		<TooltipProvider>
			<MemoryRouter initialEntries={[entry]}>
				<ImagesPage />
				<Location />
			</MemoryRouter>
		</TooltipProvider>,
	);
}

const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

describe("ImagesPage", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.images = images;
		mocks.servers = servers;
		mocks.isError = false;
		mocks.polling = false;
		mocks.manage = true;
		useCleanupStore.getState().reset();
		usePullStore.getState().reset();
		useCleanupStore.setState({ startRemove: mocks.startRemove });
	});

	it("lists the largest images first with their state", () => {
		renderPage();

		expect(screen.getByRole("heading", { name: "Servers" })).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /^Images/ })).toHaveAttribute("aria-current", "page");
		const [first, second, third, fourth] = bodyRows();
		expect(first).toHaveTextContent("n8nio/n8n:1.64");
		expect(first).toHaveTextContent("1 container");
		expect(first).toHaveTextContent("1.1 GB");
		expect(first).toHaveTextContent("2 weeks ago");
		expect(second).toHaveTextContent("Unused");
		expect(third).toHaveTextContent("TakeFlow DEV");
		expect(fourth).toHaveTextContent("Dangling");
		expect(
			screen.getByText(
				"Showing 4 of 4 images on 2 servers · sorted by size · 3 unused take 1.7 GB",
			),
		).toBeInTheDocument();
	});

	it("keeps the filters and sort in the URL", async () => {
		const user = userEvent.setup();
		renderPage("/images?state=unused");

		expect(bodyRows()).toHaveLength(3);
		expect(screen.getByRole("button", { name: "Unused 3" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		await user.click(screen.getByRole("button", { name: "All 4" }));
		await user.click(screen.getByRole("button", { name: "Image" }));
		expect(screen.getByTestId("location")).toHaveTextContent("sort=name");
		expect(bodyRows()[0]).toHaveTextContent("<none>:<none>");
		expect(within(bodyRows()[0] as HTMLElement).getByTestId("dangling-id")).toHaveClass(
			"@min-[960px]:hidden",
		);
		expect(within(bodyRows()[0] as HTMLElement).getByTestId("dangling-id")).toHaveTextContent(
			/^d0000000$/,
		);
		const inUse = screen.getByRole("columnheader", { name: /In use/ });
		expect(inUse).toHaveClass("@min-[640px]:table-cell");
		const column = Array.from(inUse.parentElement?.children ?? []).indexOf(inUse);
		expect(bodyRows()[0]?.children[column]).toHaveClass("hidden", "@min-[640px]:table-cell");
		expect(screen.getByRole("button", { name: /^Sort:/ })).toHaveClass(
			"data-[state=open]:border-primary",
		);
		expect(within(bodyRows()[0] as HTMLElement).getByText("<none>")).toHaveClass(
			"font-medium",
			"text-subtle",
		);

		await user.type(
			screen.getByRole("textbox", { name: "Search repository, tag or image ID" }),
			"mysql",
		);
		expect(bodyRows()).toHaveLength(1);
		await vi.waitFor(
			() => expect(screen.getByTestId("location")).toHaveTextContent("search=mysql"),
			{
				timeout: 2000,
			},
		);
	});

	it("selects only images that are not in use and removes them together", async () => {
		const user = userEvent.setup();
		renderPage();

		expect(screen.getByRole("checkbox", { name: "Select n8nio/n8n:1.64" })).toBeDisabled();
		await user.click(screen.getByRole("checkbox", { name: "Select all images on this page" }));
		expect(screen.getByText("3 selected on 2 servers · 1.7 GB")).toBeInTheDocument();
		await user.click(screen.getByRole("checkbox", { name: /Select <none>/ }));
		expect(screen.getByText("2 selected on 2 servers · 1.6 GB")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Remove" }));
		const dialog = screen.getByRole("dialog", { name: "Remove 2 images?" });
		expect(within(dialog).getByText("2 servers · frees 1.6 GB")).toBeInTheDocument();
		expect(within(dialog).getByText("mysql:8.0")).toBeInTheDocument();
		mocks.startRemove.mockReturnValue(true);
		await user.click(within(dialog).getByRole("button", { name: "Remove 2" }));

		expect(mocks.startRemove).toHaveBeenCalledWith([
			{
				server: { id: "s1", name: "TakeFlow PROD" },
				image: { id: "b", name: "n8nio/n8n:1.58", size: GB },
			},
			{
				server: { id: "s2", name: "TakeFlow DEV" },
				image: { id: "c", name: "mysql:8.0", size: 573 * MB },
			},
		]);
		expect(screen.queryByText(/selected on/)).not.toBeInTheDocument();
	});

	it("keeps the selection when the removal could not start", async () => {
		const user = userEvent.setup();
		mocks.startRemove.mockReturnValue(false);
		renderPage();

		await user.click(screen.getByRole("checkbox", { name: "Select all images on this page" }));
		await user.click(screen.getByRole("button", { name: "Remove" }));
		await user.click(screen.getByRole("button", { name: /^Remove \d/ }));

		expect(screen.getByText(/selected on/)).toBeInTheDocument();
	});

	it("pulls and prunes on every server or on the filtered one", async () => {
		const user = userEvent.setup();
		const view = renderPage();

		await user.click(screen.getByRole("button", { name: "Pull image" }));
		expect(usePullStore.getState().view).toEqual({
			ref: "",
			serverIDs: ["s1", "s2"],
			fleet: true,
		});
		await user.click(screen.getByRole("button", { name: "Prune…" }));
		expect(mocks.prune).toHaveBeenLastCalledWith(["s1", "s2"]);
		view.unmount();

		usePullStore.getState().reset();
		renderPage("/images?server=s2");
		await user.click(screen.getByRole("button", { name: "Pull image" }));
		expect(usePullStore.getState().view).toEqual({
			ref: "",
			serverIDs: ["s1", "s2"],
			fleet: true,
			selected: ["s2"],
		});
		await user.click(screen.getByRole("button", { name: "Prune…" }));
		expect(mocks.prune).toHaveBeenLastCalledWith(["s2"]);
	});

	it("shows one banner for every offline server with images in view", () => {
		mocks.servers = [
			{ ...servers[0], status: "offline", last_seen: "2026-12-02T13:00:00" },
			{ ...servers[1], status: "offline", last_seen: "2026-12-02T14:02:00" },
			{ id: "s3", name: "Empty box", status: "offline", orchestrator: "docker" },
		];
		renderPage();

		const banner = screen.getByText("2 servers offline: TakeFlow PROD and TakeFlow DEV");
		expect(banner).toBeInTheDocument();
		expect(screen.queryByText(/Empty box offline/)).not.toBeInTheDocument();
	});

	it("removes one filter from its chip", async () => {
		const user = userEvent.setup();
		renderPage("/images?search=zzz&state=unused");

		await user.click(screen.getByRole("button", { name: "Remove filter zzz" }));

		expect(screen.getByRole("textbox", { name: /Search repository/ })).toHaveValue("");
		expect(screen.getByRole("button", { name: /^Unused/ })).toHaveAttribute("aria-pressed", "true");
	});

	it("says how often a stale list was retried", () => {
		mocks.isError = true;
		renderPage();

		expect(screen.getByText("Tried 2 times · the next live update retries it")).toBeInTheDocument();
	});

	it("sorts from the menu the way the frame lists it", async () => {
		const user = userEvent.setup();
		renderPage();

		await user.click(screen.getByRole("button", { name: /^Sort:/ }));

		expect(screen.getByText("Sort by")).toBeInTheDocument();
		expect(screen.getByText("Pick the current one again to flip the order.")).toBeInTheDocument();
		expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
			"Image",
			"ID",
			"Size",
			"In use",
			"Created",
		]);
		await user.click(screen.getByRole("menuitem", { name: "Size" }));
		expect(screen.getByTestId("location")).toHaveTextContent("sort=size");
	});

	it("keeps the search text at the size of the frame", () => {
		renderPage();

		expect(screen.getByRole("textbox", { name: /Search repository/ })).toHaveClass(
			"md:text-[13px]",
		);
	});

	it("dims offline servers and leaves them out of changes", () => {
		mocks.servers = [
			servers[0],
			{ ...servers[1], status: "offline", last_seen: "2026-12-02T14:02:00" },
		];
		renderPage();

		expect(screen.getByText(/^TakeFlow DEV offline since \d\d:\d\d/)).toBeInTheDocument();
		expect(screen.getByText("Pull, remove and prune skip TakeFlow DEV")).toBeInTheDocument();
		expect(screen.getByRole("checkbox", { name: "Select mysql:8.0" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Remove mysql:8.0" })).toBeDisabled();
	});

	it("notes only the offline servers the filter can reach", () => {
		mocks.servers = [
			servers[0],
			{ ...servers[1], status: "offline", last_seen: "2026-12-02T14:02:00" },
		];
		renderPage("/images?server=s1");

		expect(screen.queryByText(/^Pull, remove and prune skip/)).not.toBeInTheDocument();
	});

	it("reports a pull that finished with errors and retries the failed servers", async () => {
		const user = userEvent.setup();
		const start = vi.fn();
		const job = (serverID: string, phase: string, error = "") => ({
			serverID,
			ref: "acme/api:2.9.0",
			phase,
			layers: [],
			error,
			startedAt: 1,
			endedAt: 2,
			announced: true,
		});
		usePullStore.setState({
			start,
			jobs: {
				a: job("s1", "failed", "pull access denied") as never,
				b: job("s2", "done") as never,
			},
		});
		renderPage();

		expect(screen.getByText("Pull finished with errors · 1 of 2")).toBeInTheDocument();
		expect(screen.getByText("TakeFlow PROD: pull access denied")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Try again" }));

		expect(start).toHaveBeenCalledWith(["s1"], "acme/api:2.9.0");
	});

	it("shows loading, empty, unmatched and failed states", async () => {
		const user = userEvent.setup();
		mocks.images = undefined;
		const loading = renderPage();
		expect(screen.getByText("Loading images")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^All/ })).toHaveTextContent(/^All$/);
		loading.unmount();

		mocks.images = [];
		const empty = renderPage();
		expect(screen.getByText("No images yet")).toBeInTheDocument();
		expect(screen.getByText("Pull image can target several servers at once.")).toBeInTheDocument();
		empty.unmount();

		mocks.images = images;
		const unmatched = renderPage("/images?search=zzz");
		expect(screen.getByText("No images match your filters")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Clear filters" }));
		expect(bodyRows()).toHaveLength(4);
		unmatched.unmount();

		mocks.isError = true;
		const stale = renderPage();
		expect(
			screen.getByText(/^Couldn't refresh · showing the list from \d\d:\d\d/),
		).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(mocks.refetch).toHaveBeenCalled();
		stale.unmount();

		mocks.images = undefined;
		renderPage();
		expect(screen.getByText("Couldn't load images")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Unused/ })).toHaveTextContent(/^Unused$/);
	});

	it("keeps the error up while a failed list is polled again", () => {
		mocks.images = undefined;
		mocks.polling = true;
		renderPage();

		expect(screen.getByText("Couldn't load images")).toBeInTheDocument();
	});

	it("is read only without images.manage", () => {
		mocks.manage = false;
		renderPage();

		expect(screen.queryByRole("button", { name: "Pull image" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Prune…" })).not.toBeInTheDocument();
		expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
	});
});
