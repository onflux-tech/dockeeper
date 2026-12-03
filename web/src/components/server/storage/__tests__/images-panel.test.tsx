import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCleanupStore } from "@/stores/cleanup-store";
import { usePullStore } from "@/stores/pull-store";
import { ImagesPanel } from "../images-panel";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

const mocks = vi.hoisted(() => ({ prune: vi.fn(), remove: vi.fn(), mutate: vi.fn() }));

vi.mock("@/components/images/prune-dialog", () => ({
	PruneDialog: (props: { open: boolean; serverIDs: string[]; defaultAll?: boolean }) => {
		if (props.open) mocks.prune(props.serverIDs, props.defaultAll);
		return null;
	},
}));
vi.mock("@/hooks/use-images", () => ({
	useImageRemove: () => ({ mutate: mocks.mutate }),
}));

const image = (tag: string, size: number, extra = {}) => ({
	id: tag || "dangling",
	server: "s1",
	image_id: "9f2c1d0a1111",
	tags: tag ? [tag] : [],
	size,
	in_use: false,
	...extra,
});

const images = [
	image("postgres:16", 432 * MB, { in_use: true }),
	image("n8nio/n8n:1.72.1", 1.1 * GB, { in_use: true }),
	image("checkout:1.41", 980 * MB),
	image("", 640 * MB),
] as never[];

const server = { id: "s1", name: "TakeFlow PROD" };

function renderPanel(extra: Partial<React.ComponentProps<typeof ImagesPanel>> = {}) {
	return render(
		<ImagesPanel server={server as never} images={images} canManage isOffline={false} {...extra} />,
	);
}

describe("ImagesPanel", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		useCleanupStore.getState().reset();
		usePullStore.getState().reset();
	});

	it("totals the disk and lists the largest images first", () => {
		renderPanel();

		expect(screen.getByText("3.1 GB")).toBeInTheDocument();
		expect(screen.getByText("on disk across 4 images")).toBeInTheDocument();
		expect(screen.getByText("2 · 1.5 GB")).toBeInTheDocument();
		expect(screen.getByText("2 · 1.6 GB")).toBeInTheDocument();
		const names = screen.getAllByRole("listitem").map((item) => item.textContent);
		expect(names[0]).toContain("n8nio/n8n:1.72.1");
		expect(names[1]).toContain("checkout:1.41");
		expect(names[1]).toContain("unused");
		expect(names[2]).toContain("<none> 9f2c1d0a");
		expect(names[2]).toContain("dangling");
		expect(screen.queryByRole("button", { name: "Remove postgres:16" })).not.toBeInTheDocument();
	});

	it("prunes, pulls and opens the review", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: /^Prune 1 dangling/ }));
		expect(mocks.prune).toHaveBeenLastCalledWith(["s1"], false);

		await user.click(screen.getByRole("button", { name: "Pull" }));
		expect(usePullStore.getState().view).toEqual({ ref: "", serverIDs: ["s1"] });

		await user.click(screen.getByRole("button", { name: "More prune options" }));
		expect(screen.getByText("Prune on TakeFlow PROD")).toBeInTheDocument();
		expect(
			screen.getByText("Prune asks first. Review cleanup also lists unused volumes."),
		).toBeInTheDocument();
		await user.click(screen.getByRole("menuitem", { name: /All unused images/ }));
		expect(mocks.prune).toHaveBeenLastCalledWith(["s1"], true);

		await user.click(screen.getByRole("button", { name: "More prune options" }));
		await user.click(screen.getByRole("menuitem", { name: "Review cleanup…" }));
		expect(useCleanupStore.getState().view).toEqual({ type: "review", serverID: "s1" });
	});

	it("draws the row remove button and the prune menu like the frame", async () => {
		const user = userEvent.setup();
		renderPanel();

		const [remove] = screen.getAllByRole("button", { name: /^Remove / });
		expect(remove).toHaveClass("size-6", "has-[>svg]:px-0", "text-destructive");
		await user.click(screen.getByRole("button", { name: "More prune options" }));
		const trigger = document.querySelector('[aria-label="More prune options"]') as HTMLElement;
		expect(trigger).toHaveClass(
			"data-[state=open]:border-primary",
			"data-[state=open]:bg-secondary",
		);
		expect(trigger.querySelector("svg")).toHaveClass("group-data-[state=open]:rotate-180");
		expect(screen.getByRole("menu")).toHaveClass("w-[360px]");
		expect(screen.getByText(/^Prune on /)).toHaveClass(
			"text-[11px]",
			"font-semibold",
			"tracking-normal",
		);
		expect(screen.getAllByRole("menuitem")[0]).toHaveClass("[&_svg]:size-[15px]!");
	});

	it("confirms before removing an unused image", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Remove checkout:1.41" }));
		const dialog = screen.getByRole("dialog", { name: "Remove checkout:1.41?" });
		await user.click(within(dialog).getByRole("button", { name: "Remove image" }));

		expect(mocks.mutate).toHaveBeenCalledWith({ id: "checkout:1.41", force: true });
	});

	it("shows a failed prune with a way to try again", async () => {
		const user = userEvent.setup();
		const retry = vi.fn();
		useCleanupStore.setState({
			retry,
			runs: {
				s1: {
					id: "s1",
					kind: "prune",
					finished: true,
					announced: true,
					steps: [
						{
							kind: "images",
							server,
							all: false,
							reclaimed: 0,
							state: "failed",
							error: "a prune operation is already running",
						},
					],
				},
			},
		});
		renderPanel();

		expect(screen.getByText("Prune failed")).toBeInTheDocument();
		expect(screen.getByText("a prune operation is already running")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Try again" }));

		expect(retry).toHaveBeenCalledWith("s1", "images");
	});

	it("is read only without images.manage and while offline", () => {
		const view = renderPanel({ canManage: false });
		expect(screen.queryByRole("button", { name: "Pull" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Prune/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
		view.unmount();

		renderPanel({ isOffline: true });
		expect(screen.getByRole("button", { name: "Pull" })).toBeDisabled();
		expect(screen.getByRole("button", { name: /^Prune 1 dangling/ })).toBeDisabled();
		expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
	});
});
