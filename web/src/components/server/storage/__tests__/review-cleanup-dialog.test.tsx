import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCleanupStore, type CleanupRun } from "@/stores/cleanup-store";
import { CleanupRunDialog, ReviewCleanupDialog } from "../review-cleanup-dialog";

const GB = 1024 ** 3;
const anonymous = "4f1c9e2a7b3d".padEnd(64, "0");

const mocks = vi.hoisted(() => ({
	capabilities: [] as string[],
	images: [] as unknown[],
	volumes: [] as unknown[],
	containers: [] as unknown[],
	records: [] as unknown[],
	recordsFailed: false,
	navigate: vi.fn(),
}));

vi.mock("react-router", async () => ({
	...(await vi.importActual<typeof import("react-router")>("react-router")),
	useNavigate: () => mocks.navigate,
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => mocks.capabilities.includes(cap),
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: [{ id: "s1", name: "TakeFlow PROD" }] }),
}));

vi.mock("@/hooks/use-images", () => ({
	useImagesList: () => ({ data: mocks.images, isPending: false }),
}));

vi.mock("@/hooks/use-volumes", () => ({
	useServerVolumes: () => ({ data: mocks.volumes, isPending: false }),
}));

vi.mock("@/hooks/use-server-resources", () => ({
	useServerContainers: () => ({ data: mocks.containers, isPending: false }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupRecords: () =>
		mocks.recordsFailed
			? { data: undefined, isPending: false, isError: true, refetch: vi.fn() }
			: { data: mocks.records, refetch: vi.fn() },
}));

const image = (tags: string[], size: number, inUse = false) => ({
	id: tags.join() + size,
	server: "s1",
	image_id: "abc",
	tags,
	size,
	in_use: inUse,
});

const volume = (id: string, name: string, labels: Record<string, string> = {}) => ({
	id,
	name,
	driver: "local",
	size: 0,
	labels,
	in_use: false,
});

function renderReview() {
	return render(
		<MemoryRouter>
			<ReviewCleanupDialog serverID="s1" />
		</MemoryRouter>,
	);
}

describe("ReviewCleanupDialog", () => {
	const startCleanup = vi.fn();

	beforeEach(() => {
		useCleanupStore.setState({ startCleanup, runs: {}, view: { type: "review", serverID: "s1" } });
		startCleanup.mockClear();
		mocks.capabilities = [
			"images.view",
			"images.manage",
			"volumes.view",
			"volumes.manage",
			"containers.view",
			"backups.view",
		];
		mocks.recordsFailed = false;
		mocks.images = [image([], 3 * GB), image(["app:1"], GB), image(["db:1"], GB, true)];
		mocks.volumes = [
			volume("v1", anonymous),
			volume("v2", "traefik_acme_old", { "com.docker.compose.project": "proxy" }),
			volume("v3", "old_minio_data"),
			volume("v4", "pgdata"),
		];
		mocks.containers = [
			{ id: "c1", name: "db", status: "exited", volumes: [{ Type: "volume", Name: "pgdata" }] },
		];
		mocks.records = [
			{
				id: "r1",
				volume_name: "traefik_acme_old",
				status: "success",
				completed_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
				started_at: "",
			},
		];
	});

	it("offers unused images and picks no volume by default", async () => {
		const user = userEvent.setup();
		renderReview();

		const dialog = screen.getByRole("dialog", { name: "Review cleanup on TakeFlow PROD" });
		expect(
			within(dialog).getByText("4.0 GB of images and 3 volumes aren't used"),
		).toBeInTheDocument();
		expect(within(dialog).getByRole("radio", { name: /Dangling only/ })).toBeChecked();
		expect(within(dialog).getByText("1 · 3.0 GB")).toBeInTheDocument();
		expect(within(dialog).getByText("2 · 4.0 GB")).toBeInTheDocument();
		expect(within(dialog).getByText("3 unused · none picked")).toBeInTheDocument();
		expect(within(dialog).queryByText("pgdata")).not.toBeInTheDocument();
		expect(within(dialog).getByText("backed up 3 d ago")).toBeInTheDocument();
		expect(within(dialog).getByText("named · stack proxy")).toBeInTheDocument();
		expect(within(dialog).getByText("Frees about 3.0 GB")).toBeInTheDocument();

		await user.click(within(dialog).getByRole("button", { name: "Prune images" }));

		expect(startCleanup).toHaveBeenCalledWith(
			{ id: "s1", name: "TakeFlow PROD" },
			{ images: "dangling", volumes: [] },
		);
	});

	it("keeps dangling only picked when the dangling images go away", async () => {
		const user = userEvent.setup();
		const view = renderReview();
		expect(screen.getByRole("radio", { name: /Dangling only/ })).toBeChecked();

		mocks.images = [image(["app:1"], GB), image(["db:1"], GB, true)];
		view.rerender(
			<MemoryRouter>
				<ReviewCleanupDialog serverID="s1" />
			</MemoryRouter>,
		);

		expect(screen.getByRole("radio", { name: /All unused/ })).not.toBeChecked();
		await user.click(screen.getByRole("button", { name: "Prune images" }));
		expect(startCleanup).toHaveBeenCalledWith(
			{ id: "s1", name: "TakeFlow PROD" },
			{ images: "dangling", volumes: [] },
		);
	});

	it("picks no images when nothing is dangling", async () => {
		const user = userEvent.setup();
		mocks.images = [image(["app:1"], GB), image(["db:1"], GB, true)];
		renderReview();

		expect(screen.getByRole("radio", { name: /All unused/ })).not.toBeChecked();
		expect(screen.getByRole("button", { name: "Clean up" })).toBeDisabled();

		await user.click(screen.getByRole("checkbox", { name: "old_minio_data" }));
		await user.click(screen.getByRole("button", { name: "Clean up" }));
		expect(startCleanup).toHaveBeenCalledWith(
			{ id: "s1", name: "TakeFlow PROD" },
			{ images: null, volumes: [{ id: "v3", name: "old_minio_data" }] },
		);
	});

	it("does not call volumes unprotected when the backup history failed", () => {
		mocks.recordsFailed = true;
		renderReview();

		expect(screen.queryByText("no backup")).not.toBeInTheDocument();
		expect(
			screen.getByText(
				"Backup history couldn't be loaded. Check Backups before removing a volume.",
			),
		).toBeInTheDocument();
	});

	it("draws the picked image option as the frame does", () => {
		renderReview();

		const radio = screen.getByRole("radio", { name: /Dangling only/ });
		expect(radio.closest("label")).toHaveClass("items-start");
		expect(radio.nextElementSibling).toHaveClass(
			"outline-[5px]",
			"-outline-offset-[2.5px]",
			"outline-primary",
		);
	});

	it("warns about picked volumes without a backup", async () => {
		const user = userEvent.setup();
		renderReview();

		await user.click(screen.getByRole("radio", { name: /All unused/ }));
		await user.click(screen.getByRole("checkbox", { name: "4f1c9e2a7b3d" }));
		await user.click(screen.getByRole("checkbox", { name: "old_minio_data" }));

		expect(screen.getByText("3 unused · 2 picked")).toBeInTheDocument();
		expect(
			screen.getByText(
				"2 of the volumes you picked have no backup. Their data is gone for good once they're removed.",
			),
		).toBeInTheDocument();
		expect(screen.getByText("Frees about 4.0 GB plus 2 volumes")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Clean up" }));

		expect(startCleanup).toHaveBeenCalledWith(
			{ id: "s1", name: "TakeFlow PROD" },
			{
				images: "all",
				volumes: [
					{ id: "v1", name: anonymous },
					{ id: "v3", name: "old_minio_data" },
				],
			},
		);
	});

	it("shows four volumes until asked for the rest", async () => {
		const user = userEvent.setup();
		mocks.volumes = ["a", "b", "c", "d", "e", "f"].map((name) => volume(name, name));
		mocks.containers = [];
		renderReview();

		expect(screen.getAllByRole("checkbox")).toHaveLength(4);
		await user.click(screen.getByRole("button", { name: "2 more unused volumes" }));
		expect(screen.getAllByRole("checkbox")).toHaveLength(6);
	});

	it("does not claim a volume has no backup without backups.view", () => {
		mocks.capabilities = ["images.manage", "volumes.manage", "containers.view"];
		renderReview();

		expect(screen.queryByText("no backup")).not.toBeInTheDocument();
		expect(
			screen.getByText(
				"Backup state is unknown without backups.view. Check Backups before removing a volume.",
			),
		).toBeInTheDocument();
	});

	it("hides the sections the user cannot act on", () => {
		mocks.capabilities = ["volumes.manage", "backups.view"];
		renderReview();

		expect(screen.queryByText("IMAGES")).not.toBeInTheDocument();
		expect(screen.getByText("VOLUMES")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Clean up" })).toBeDisabled();
	});

	it("says when there is nothing to clean", () => {
		mocks.images = [image(["db:1"], GB, true)];
		mocks.volumes = [];
		renderReview();

		expect(screen.getByRole("dialog", { name: "Nothing to clean up" })).toBeInTheDocument();
		expect(
			screen.getByText("No dangling or unused images and no unused volumes on this server."),
		).toBeInTheDocument();
	});
});

const server = { id: "s1", name: "TakeFlow PROD" };

function cleanupRun(extra: Partial<CleanupRun> = {}): CleanupRun {
	return {
		id: "s1",
		kind: "cleanup",
		finished: false,
		announced: false,
		steps: [
			{ kind: "images", server, all: true, reclaimed: 9.8 * GB, state: "done", error: "" },
			{ kind: "volume", server, volume: { id: "v1", name: anonymous }, state: "done", error: "" },
			{
				kind: "volume",
				server,
				volume: { id: "v3", name: "old_minio_data" },
				state: "running",
				error: "",
			},
		],
		...extra,
	};
}

function renderRun(run: CleanupRun) {
	useCleanupStore.setState({ runs: { [run.id]: run }, view: { type: "run", runID: run.id } });
	return render(
		<MemoryRouter>
			<CleanupRunDialog runID={run.id} />
		</MemoryRouter>,
	);
}

describe("CleanupRunDialog", () => {
	beforeEach(() => {
		useCleanupStore.getState().reset();
		mocks.navigate.mockClear();
	});

	it("never turns the focused retry into another action", () => {
		renderRun({
			id: "fleet",
			kind: "prune",
			finished: true,
			announced: true,
			steps: [{ kind: "images", server, all: false, reclaimed: 0, state: "failed", error: "boom" }],
		});
		const retryButton = screen.getByRole("button", { name: "Retry failed" });

		act(() =>
			useCleanupStore.setState((state) => ({
				runs: { ...state.runs, fleet: { ...(state.runs.fleet as CleanupRun), finished: false } },
			})),
		);

		expect(retryButton).not.toBeInTheDocument();
	});

	it("follows the steps while they run", async () => {
		const user = userEvent.setup();
		renderRun(cleanupRun());

		expect(screen.getByRole("dialog", { name: "Cleaning up TakeFlow PROD" })).toBeInTheDocument();
		expect(screen.getByText("Images first, then each volume · 2 of 3 steps")).toBeInTheDocument();
		expect(document.querySelector("li .animate-spin")?.parentElement).toHaveClass(
			"overflow-hidden",
		);
		expect(screen.getByText("Pruned all unused images")).toBeInTheDocument();
		expect(screen.getByText("freed 9.8 GB")).toBeInTheDocument();
		expect(screen.getByText("Removed volume 4f1c9e2a7b3d")).toBeInTheDocument();
		expect(screen.getByText("Removing volume old_minio_data")).toBeInTheDocument();
		expect(
			screen.getByText(
				"You can close this. The result lands in Activity › Events and in the toast.",
			),
		).toBeInTheDocument();

		await user.click(screen.getAllByRole("button", { name: "Close" }).at(-1) as HTMLElement);

		expect(useCleanupStore.getState().view).toBeNull();
		expect(useCleanupStore.getState().runs.s1).toBeDefined();
	});

	it("reports a bulk image removal and retries the failed ones", async () => {
		const user = userEvent.setup();
		const retry = vi.fn();
		useCleanupStore.setState({ retry });
		renderRun({
			id: "remove",
			kind: "remove",
			finished: true,
			announced: true,
			steps: [
				{
					kind: "image",
					server: { id: "s1", name: "TakeFlow PROD" },
					image: { id: "i1", name: "api:1", size: GB },
					reclaimed: GB,
					state: "done",
					error: "",
				},
				{
					kind: "image",
					server: { id: "s2", name: "TakeFlow DEV" },
					image: { id: "i2", name: "api:2", size: GB },
					reclaimed: 0,
					state: "failed",
					error: "image is in use",
				},
			],
		});

		expect(screen.getByRole("dialog", { name: "Removed 1 of 2" })).toBeInTheDocument();
		expect(screen.getByText("1 failed · TakeFlow PROD · TakeFlow DEV")).toBeInTheDocument();
		expect(screen.getByText("api:1")).toBeInTheDocument();
		expect(screen.getByText("image is in use")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Open Storage" })).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry failed" }));

		expect(retry).toHaveBeenCalledWith("remove");
	});

	it("reports what was kept and why", async () => {
		const user = userEvent.setup();
		const run = cleanupRun({ finished: true });
		run.steps[2] = {
			kind: "volume",
			server,
			volume: { id: "v3", name: "old_minio_data" },
			state: "failed",
			error: "volume is in use by container minio-old",
		};
		renderRun(run);

		expect(
			screen.getByRole("dialog", { name: "Cleanup finished with one problem" }),
		).toBeInTheDocument();
		expect(
			screen.getByText("TakeFlow PROD · freed 9.8 GB · 1 of 2 volumes removed"),
		).toBeInTheDocument();
		expect(screen.getByText("Volume old_minio_data")).toBeInTheDocument();
		expect(screen.getByText("kept")).toBeInTheDocument();
		expect(
			screen.getByText("old_minio_data: volume is in use by container minio-old"),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Open Storage" }));

		expect(mocks.navigate).toHaveBeenCalledWith("/servers/s1?tab=storage");
		expect(useCleanupStore.getState().runs.s1).toBeUndefined();
	});

	it("reports a prune per server and retries the failed ones", async () => {
		const user = userEvent.setup();
		const retry = vi.fn();
		useCleanupStore.setState({ retry });
		renderRun({
			id: "fleet",
			kind: "prune",
			finished: true,
			announced: false,
			steps: [
				{ kind: "images", server, all: false, reclaimed: GB, state: "done", error: "" },
				{
					kind: "images",
					server: { id: "s2", name: "TakeFlow DEV" },
					all: false,
					reclaimed: 0,
					state: "failed",
					error: "Another prune is already running",
				},
			],
		});

		expect(
			screen.getByRole("dialog", { name: "Prune finished with one problem" }),
		).toBeInTheDocument();
		expect(screen.getByText("2 servers · freed 1.0 GB · 1 failed")).toBeInTheDocument();
		expect(screen.getByText("Pruned images on TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("Images on TakeFlow DEV")).toBeInTheDocument();
		expect(screen.getByText("TakeFlow DEV: Another prune is already running")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Retry failed" }));

		expect(retry).toHaveBeenCalledWith("fleet");
	});
});
