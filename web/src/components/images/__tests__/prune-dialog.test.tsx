import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCleanupStore } from "@/stores/cleanup-store";
import { PruneDialog } from "../prune-dialog";

const GB = 1024 ** 3;

const mocks = vi.hoisted(() => ({
	images: [] as unknown[] | undefined,
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [
			{ id: "s1", name: "TakeFlow PROD", orchestrator: "docker", status: "online" },
			{ id: "s2", name: "TakeFlow DEV", orchestrator: "docker", status: "online" },
			{ id: "s3", name: "host-only-e2e", orchestrator: "none", status: "online" },
		],
	}),
}));

vi.mock("@/hooks/use-images", () => ({
	useImagesList: () => ({ data: mocks.images }),
}));

const image = (server: string, tags: string[], size: number, inUse = false) => ({
	id: server + tags.join() + size,
	server,
	image_id: "abc",
	tags,
	size,
	in_use: inUse,
	containers: inUse ? 1 : 0,
});

describe("PruneDialog", () => {
	const startPrune = vi.fn();

	beforeEach(() => {
		useCleanupStore.setState({ startPrune, runs: {}, view: null });
		startPrune.mockClear();
		mocks.images = [
			image("s1", [], 2 * GB),
			image("s1", ["app:1"], GB),
			image("s1", ["db:1"], GB, true),
			image("s2", [], GB),
		];
	});

	it("confirms before pruning one server", async () => {
		const user = userEvent.setup();
		const onOpenChange = vi.fn();
		render(<PruneDialog open serverIDs={["s1"]} onOpenChange={onOpenChange} />);

		const dialog = screen.getByRole("dialog", { name: "Prune images on TakeFlow PROD?" });
		expect(within(dialog).getByRole("radio", { name: /Dangling only/ })).toBeChecked();
		expect(within(dialog).getByText("Frees about 2.0 GB.")).toBeInTheDocument();
		expect(startPrune).not.toHaveBeenCalled();

		await user.click(within(dialog).getByRole("radio", { name: /All unused/ }));
		await user.click(within(dialog).getByRole("button", { name: "Prune 2 images" }));

		expect(startPrune).toHaveBeenCalledWith([{ id: "s1", name: "TakeFlow PROD" }], true);
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("says why a single server cannot be pruned", () => {
		render(<PruneDialog open serverIDs={["s3"]} onOpenChange={vi.fn()} />);

		expect(screen.getByRole("alert")).toHaveTextContent("host-only-e2e: host only · no Docker");
		expect(screen.queryByText(/^Frees about/)).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Prune 0 images" })).toBeDisabled();
	});

	it("lists the servers of a fleet prune and skips the ones without Docker", async () => {
		const user = userEvent.setup();
		render(<PruneDialog open serverIDs={["s1", "s2", "s3"]} onOpenChange={vi.fn()} />);

		expect(screen.getByRole("dialog", { name: "Prune images on 2 servers?" })).toBeInTheDocument();
		expect(screen.getByText("Servers › Images")).toBeInTheDocument();
		expect(screen.getByText("1 image · 2.0 GB")).toBeInTheDocument();
		expect(screen.getByRole("checkbox", { name: "host-only-e2e" })).toBeDisabled();
		expect(screen.getByText("host only · no Docker")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Runs on each server in turn. If one fails, the others still run, and you get the result per server. Frees about 3.0 GB.",
			),
		).toBeInTheDocument();

		await user.click(screen.getByRole("checkbox", { name: "TakeFlow DEV" }));
		await user.click(screen.getByRole("button", { name: "Prune 1 image" }));

		expect(startPrune).toHaveBeenCalledWith([{ id: "s1", name: "TakeFlow PROD" }], false);
	});

	it("names how many servers are still picked", async () => {
		const user = userEvent.setup();
		render(<PruneDialog open serverIDs={["s1", "s2", "s3"]} onOpenChange={vi.fn()} />);

		await user.click(screen.getByRole("checkbox", { name: "TakeFlow DEV" }));

		expect(screen.getByRole("dialog", { name: "Prune images on 1 server?" })).toBeInTheDocument();
	});

	it("leaves out the servers with nothing to prune", () => {
		mocks.images = [image("s1", [], GB), image("s2", ["app:1"], GB)];
		render(<PruneDialog open serverIDs={["s1", "s2"]} onOpenChange={vi.fn()} />);

		const empty = screen.getByRole("checkbox", { name: "TakeFlow DEV" });
		expect(empty).toBeDisabled();
		expect(empty).not.toBeChecked();
		expect(screen.getByText("nothing to prune")).toBeInTheDocument();
		expect(screen.getByRole("dialog", { name: "Prune images on 1 server?" })).toBeInTheDocument();
	});

	it("has nothing to confirm without prunable images", () => {
		mocks.images = [image("s1", ["db:1"], GB, true)];
		render(<PruneDialog open serverIDs={["s1"]} onOpenChange={vi.fn()} />);

		expect(screen.getByRole("button", { name: "Prune 0 images" })).toBeDisabled();
	});

	it("still prunes when the image list cannot be read", async () => {
		const user = userEvent.setup();
		mocks.images = undefined;
		render(<PruneDialog open serverIDs={["s1"]} onOpenChange={vi.fn()} />);

		await user.click(screen.getByRole("button", { name: "Prune images" }));

		expect(startPrune).toHaveBeenCalledWith([{ id: "s1", name: "TakeFlow PROD" }], false);
	});
});
