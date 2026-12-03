import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCleanupStore } from "@/stores/cleanup-store";
import { StorageTab } from "../storage-tab";

const GB = 1024 ** 3;

const mocks = vi.hoisted(() => ({
	trigger: vi.fn(),
	remove: vi.fn(),
	denied: new Set<string>(),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => !mocks.denied.has(capability),
}));
vi.mock("@/hooks/use-backups", () => ({ useTriggerBackup: () => ({ mutate: mocks.trigger }) }));
vi.mock("@/hooks/use-volumes", () => ({ useRemoveVolume: () => ({ mutate: mocks.remove }) }));
vi.mock("@/hooks/use-images", () => ({ useImageRemove: () => ({ mutate: vi.fn() }) }));
vi.mock("@/components/images/prune-dialog", () => ({ PruneDialog: () => null }));
vi.mock("@/components/backups/policy-dialog", () => ({
	PolicyDialog: (props: { initialVolume?: string }) => (
		<div role="dialog" aria-label="policy">
			{props.initialVolume}
		</div>
	),
}));
vi.mock("@/components/volumes/inspect-volume-dialog", () => ({
	InspectVolumeDialog: (props: { volume: { name: string } }) => (
		<div role="dialog" aria-label="inspect">
			{props.volume.name}
		</div>
	),
}));
vi.mock("@/components/cascade-delete-dialog", () => ({
	CascadeDeleteDialog: (props: {
		entityName: string;
		anonymous?: boolean;
		serverName?: string;
		onConfirm: (options: { keep_backup_records: boolean }) => void;
	}) => (
		<div role="dialog" aria-label="remove volume">
			{props.entityName} · {props.serverName} · {String(props.anonymous)}
			<button type="button" onClick={() => props.onConfirm({ keep_backup_records: true })}>
				confirm
			</button>
		</div>
	),
}));

const anonymous = "4f1c9e2a7b3d".padEnd(64, "0");
const server = { id: "s1", name: "TakeFlow PROD", last_seen: "2026-12-02 14:02:00" } as never;

const volumes = [
	{ id: "v1", name: "data_pgdata", driver: "local", size: 0, labels: {}, in_use: true },
	{ id: "v2", name: anonymous, driver: "local", size: 0, labels: {}, in_use: false },
] as never[];

const containers = [
	{
		id: "c1",
		name: "postgres",
		status: "running",
		volumes: [{ Type: "volume", Name: "data_pgdata" }],
	},
] as never[];

const images = [
	{ id: "i1", server: "s1", image_id: "a", tags: ["checkout:1.41"], size: GB, in_use: false },
] as never[];

function renderTab(extra: Partial<React.ComponentProps<typeof StorageTab>> = {}) {
	const onNewVolume = vi.fn();
	render(
		<StorageTab
			server={server}
			volumes={volumes}
			images={images}
			containers={containers}
			policies={[]}
			records={[]}
			disk={undefined}
			hostApps={[]}
			isOffline={false}
			onNewVolume={onNewVolume}
			{...extra}
		/>,
	);
	return { onNewVolume };
}

describe("StorageTab", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.denied.clear();
		useCleanupStore.getState().reset();
	});

	it("wires the volume actions to their dialogs", async () => {
		const user = userEvent.setup();
		const { onNewVolume } = renderTab();

		expect(screen.getByText("1 image · plus 1 unused volume")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Review cleanup" }));
		expect(useCleanupStore.getState().view).toEqual({ type: "review", serverID: "s1" });

		await user.click(screen.getByRole("button", { name: "New volume" }));
		expect(onNewVolume).toHaveBeenCalled();

		await user.click(screen.getByRole("button", { name: "Add backup" }));
		expect(screen.getByRole("dialog", { name: "policy" })).toHaveTextContent("data_pgdata");

		await user.click(screen.getByRole("button", { name: "Inspect 4f1c9e2a7b3d" }));
		expect(screen.getByRole("dialog", { name: "inspect" })).toHaveTextContent(anonymous);

		await user.click(screen.getByRole("button", { name: "Remove 4f1c9e2a7b3d" }));
		const dialog = screen.getByRole("dialog", { name: "remove volume" });
		expect(dialog).toHaveTextContent("4f1c9e2a7b3d · TakeFlow PROD · true");
		await user.click(within(dialog).getByRole("button", { name: "confirm" }));

		expect(mocks.remove).toHaveBeenCalledWith({
			id: "v2",
			cascade_options: { keep_backup_records: true },
		});
		expect(screen.queryByRole("dialog", { name: "remove volume" })).not.toBeInTheDocument();
	});

	it("retries a failed backup", async () => {
		const user = userEvent.setup();
		renderTab({
			policies: [
				{
					id: "p1",
					server: "s1",
					target_type: "volume",
					volume: "data_pgdata",
					schedule: "0 3 * * *",
					enabled: true,
				},
			] as never[],
			records: [
				{
					id: "r1",
					policy: "p1",
					server: "s1",
					volume: "data_pgdata",
					status: "failed",
					error: "S3 upload timed out",
					created: new Date().toISOString(),
					started_at: new Date().toISOString(),
				},
			] as never[],
		});

		await user.click(screen.getByRole("button", { name: "Retry" }));

		expect(mocks.trigger).toHaveBeenCalledWith("p1");
	});

	it("keeps a stale read only view while offline", () => {
		renderTab({ isOffline: true });

		expect(screen.getByText(/^Sizes and usage as of \d\d:\d\d$/)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Pull" })).toBeDisabled();
		expect(screen.queryByRole("button", { name: "New volume" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Review cleanup" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Inspect/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Add backup" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /^Remove/ })).not.toBeInTheDocument();
	});

	it("keeps the readable panel when one list fails", async () => {
		const user = userEvent.setup();
		const onRetry = vi.fn();
		renderTab({ volumes: [], volumesError: "boom", onRetry });

		expect(screen.getByText("Couldn't load volumes")).toBeInTheDocument();
		expect(screen.getByText("boom")).toBeInTheDocument();
		expect(screen.queryByText("No volumes yet")).not.toBeInTheDocument();
		expect(screen.getByRole("region", { name: "Images" })).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Try again" }));

		expect(onRetry).toHaveBeenCalled();
	});

	it("says when the images could not be read", () => {
		renderTab({ images: [], imagesError: "no route" });

		expect(screen.getByText("Couldn't load images")).toBeInTheDocument();
		expect(screen.queryByText("on disk across 0 images")).not.toBeInTheDocument();
		expect(screen.queryByText("Unused images")).not.toBeInTheDocument();
	});

	it("shows only what the user may see", () => {
		mocks.denied = new Set([
			"backups.view",
			"backups.manage",
			"images.view",
			"images.manage",
			"volumes.manage",
		]);
		renderTab({ containers: null, records: null, backupsNote: "Missing backups.view" });

		expect(screen.queryByRole("region", { name: "Images" })).not.toBeInTheDocument();
		expect(screen.queryByText("Unused images")).not.toBeInTheDocument();
		expect(screen.getByText("Backup")).toBeInTheDocument();
		expect(screen.getAllByTitle("Missing backups.view")).toHaveLength(2);
		expect(screen.queryByText("Add backup")).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "New volume" })).not.toBeInTheDocument();
		const row = screen.getByText("data_pgdata").closest("li") as HTMLElement;
		expect(within(row).getByText("In use")).toBeInTheDocument();
	});
});
