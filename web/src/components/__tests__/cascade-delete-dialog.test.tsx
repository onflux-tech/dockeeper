import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { CascadeDeleteDialog } from "../cascade-delete-dialog";

const mockSinglePreview = vi.fn();
const mockBulkPreview = vi.fn();

vi.mock("@/hooks/use-cascade-preview", () => ({
	useCascadePreview: (...args: unknown[]) => mockSinglePreview(...args),
	useContainerCascadePreviews: (...args: unknown[]) => mockBulkPreview(...args),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupPolicies: () => ({ data: [] }),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
}));

const HASH = "a0d0bb598dc03caebddef9ab9876b4ac7ec29e563dbcce4ec6339d2b7533577";

function containerPreview(overrides: Record<string, unknown> = {}) {
	return {
		entity: { id: "c1", name: "aurora-erp", type: "container" },
		impact: {
			alert_rules: { deletable: 1, protected: 0 },
			volumes: {
				deletable: 1,
				protected: 0,
				items: [{ id: "v1", name: HASH, eligible: true, reason: "" }],
			},
			notification_logs: { deletable: 12, protected: 0 },
			backup_policies: { deletable: 0, protected: 0 },
			terminal_sessions: { deletable: 4, protected: 0 },
			metrics_records: { deletable: 8640, protected: 0 },
			...overrides,
		},
	};
}

function ready(data: unknown) {
	return { data, isLoading: false, isError: false, refetch: vi.fn() };
}

function rowValue(label: string) {
	const key = screen.getByText(label, { selector: "span" });
	return key.nextElementSibling as HTMLElement;
}

function renderSingle(extra: Record<string, unknown> = {}) {
	const onConfirm = vi.fn();
	const onOpenChange = vi.fn();
	render(
		<CascadeDeleteDialog
			open={true}
			onOpenChange={onOpenChange}
			entityType="container"
			entityId="c1"
			entityName="aurora-erp"
			serverName="srv-a"
			onConfirm={onConfirm}
			{...extra}
		/>,
	);
	return { onConfirm, onOpenChange };
}

describe("CascadeDeleteDialog single container", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockBulkPreview.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
		mockSinglePreview.mockReturnValue(ready(containerPreview()));
	});

	it("shows the title, the server subtitle and the destructive confirm", () => {
		renderSingle();
		expect(screen.getByRole("alertdialog")).toBeInTheDocument();
		expect(screen.getByText("Remove aurora-erp?")).toBeInTheDocument();
		expect(screen.getByText("srv-a")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Remove container" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
	});

	it("keeps a 64 character volume name inside the card", () => {
		renderSingle();
		const card = screen.getByRole("alertdialog");
		expect(card.className).toContain("overflow-x-hidden");
		expect(card.className).toContain("grid-cols-1");
		const value = rowValue("Volumes");
		expect(value.className).toContain("min-w-0");
		expect(value.className).toContain("break-words");
		expect(value.className).not.toContain("break-all");
		const name = within(value).getByText(HASH);
		expect(name.className).toContain("break-all");
		expect(screen.getByText("Remove aurora-erp?").className).toContain("break-words");
	});

	it("renders the impact rows from the preview", () => {
		renderSingle();
		expect(rowValue("Alert rules")).toHaveTextContent("1 to delete");
		expect(rowValue("Metrics records")).toHaveTextContent("8,640 to delete");
		expect(rowValue("Notification logs")).toHaveTextContent("12");
		expect(rowValue("Terminal sessions")).toHaveTextContent("4 to delete");
		expect(screen.queryByText("Backup policies")).not.toBeInTheDocument();
	});

	it("marks a protected volume as kept with the reason", () => {
		mockSinglePreview.mockReturnValue(
			ready(
				containerPreview({
					volumes: {
						deletable: 0,
						protected: 1,
						items: [
							{ id: "v1", name: "prod-uploads", eligible: false, reason: "in use by api-web-1" },
						],
					},
				}),
			),
		);
		renderSingle();
		expect(rowValue("Volumes")).toHaveTextContent("prod-uploads");
		expect(rowValue("Volumes")).toHaveTextContent("in use by api-web-1");
		expect(rowValue("Volumes")).toHaveTextContent("kept");
	});

	it("does not throw when Go serializes nil slices as null", () => {
		mockSinglePreview.mockReturnValue(
			ready(
				containerPreview({
					volumes: { deletable: 0, protected: 0, items: null },
					terminal_sessions: undefined,
				}),
			),
		);
		expect(() => renderSingle()).not.toThrow();
		expect(screen.getByText("Remove aurora-erp?")).toBeInTheDocument();
	});

	it("starts with only alert rules checked and sends the cascade options", () => {
		const { onConfirm } = renderSingle();
		const alerts = screen.getByRole("checkbox", { name: /Delete alert rules/ });
		const volumes = screen.getByRole("checkbox", { name: /Remove exclusive volumes from host/ });
		const notifications = screen.getByRole("checkbox", { name: /Delete notification logs/ });
		expect(alerts).toBeChecked();
		expect(volumes).not.toBeChecked();
		expect(notifications).not.toBeChecked();

		fireEvent.click(volumes);
		fireEvent.click(notifications);
		fireEvent.click(screen.getByRole("button", { name: "Remove container" }));

		expect(onConfirm).toHaveBeenCalledWith({
			remove_alerts: true,
			remove_volumes: true,
			remove_backups: false,
			remove_notification_logs: true,
		});
	});

	it("dims and disables options that have nothing to act on", () => {
		renderSingle();
		const backups = screen.getByRole("checkbox", {
			name: /Delete backup data for removed volumes/,
		});
		expect(backups).toBeDisabled();
		expect(backups.closest("[data-slot=option-row]")?.className).toContain("opacity-45");
		expect(backups.className).toContain("disabled:opacity-100");
		expect(screen.getByText("Delete backup data for removed volumes").className).toContain(
			"break-words",
		);
	});

	it("pads the destructive button like the prototype and lets the title column shrink", () => {
		renderSingle();
		expect(screen.getByRole("button", { name: "Remove container" }).className).toContain(
			"has-[>svg]:px-3.5",
		);
		expect(screen.getByText("Remove aurora-erp?").parentElement?.className).toContain("min-w-0");
	});

	it("shows Retry and blocks the confirm when the preview fails", () => {
		mockSinglePreview.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch: vi.fn(),
		});
		renderSingle();
		expect(screen.getByText("Couldn't load removal impact.")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Remove container" })).toBeDisabled();
	});

	it("closes with the X button", () => {
		const { onOpenChange } = renderSingle();
		fireEvent.click(screen.getByRole("button", { name: "Close" }));
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("closes with Escape", () => {
		const { onOpenChange } = renderSingle();
		fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("shows an option without anything to act on as off and keeps the default payload", () => {
		mockSinglePreview.mockReturnValue(
			ready(containerPreview({ alert_rules: { deletable: 0, protected: 0 } })),
		);
		const { onConfirm } = renderSingle();
		const alerts = screen.getByRole("checkbox", { name: /Delete alert rules/ });
		expect(alerts).toBeDisabled();
		expect(alerts).not.toBeChecked();
		expect(alerts.closest("[data-slot=option-row]")?.className).toContain("opacity-45");
		expect(screen.getByText("Delete alert rules")).toBeInTheDocument();

		fireEvent.click(screen.getByRole("button", { name: "Remove container" }));

		expect(onConfirm).toHaveBeenCalledWith({
			remove_alerts: true,
			remove_volumes: false,
			remove_backups: false,
			remove_notification_logs: false,
		});
	});

	it("draws the empty option box with the prototype contour", () => {
		renderSingle();
		const volumes = screen.getByRole("checkbox", { name: /Remove exclusive volumes from host/ });
		expect(volumes.className).toContain("border-[1.5px]");
		expect(volumes.className).toContain("border-control");
	});

	it("explains what happens when nothing is attached to the container", () => {
		mockSinglePreview.mockReturnValue(
			ready(
				containerPreview({
					alert_rules: { deletable: 0, protected: 0 },
					volumes: { deletable: 0, protected: 0, items: [] },
					notification_logs: { deletable: 0, protected: 0 },
					terminal_sessions: { deletable: 0, protected: 0 },
					metrics_records: { deletable: 0, protected: 0 },
				}),
			),
		);
		renderSingle();
		expect(
			screen.getByText("Docker removes the container. Nothing else is attached to it."),
		).toBeInTheDocument();
	});

	it("keeps the impact cells from breaking words in the middle", () => {
		renderSingle();
		expect(rowValue("Alert rules").className).not.toContain("break-all");
	});
});

describe("CascadeDeleteDialog bulk container preview", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockSinglePreview.mockReturnValue(ready(undefined));
	});

	const items = [
		{ id: "c1", name: "portal-web", serverName: "srv-a", status: "exited" },
		{ id: "c2", name: "checkout-worker", serverName: "ams-edge-01", status: "exited" },
		{ id: "c3", name: "n8n-main", serverName: "ams-edge-01", status: "restarting" },
	];

	function renderBulk() {
		render(
			<CascadeDeleteDialog
				open={true}
				onOpenChange={vi.fn()}
				entityType="container"
				entityId="c1"
				entityIds={["c1", "c2", "c3"]}
				entityName="3 containers"
				items={items}
				onConfirm={vi.fn()}
			/>,
		);
	}

	it("uses the summed preview of every container, not only the first", () => {
		mockBulkPreview.mockReturnValue(
			ready(
				containerPreview({
					alert_rules: { deletable: 3, protected: 0 },
					volumes: { deletable: 2, protected: 0, items: [] },
				}),
			),
		);
		renderBulk();
		expect(mockBulkPreview).toHaveBeenCalledWith(["c1", "c2", "c3"], true);
		expect(rowValue("Alert rules")).toHaveTextContent("3 to delete");
		expect(rowValue("Volumes")).toHaveTextContent("2 exclusive");
		expect(screen.getByRole("button", { name: "Remove 3" })).not.toBeDisabled();
	});

	it("lists the selected containers with server and status", () => {
		mockBulkPreview.mockReturnValue(ready(containerPreview()));
		renderBulk();
		expect(screen.getByText("Remove 3 containers?")).toBeInTheDocument();
		expect(screen.getByText("srv-a · ams-edge-01")).toBeInTheDocument();
		expect(screen.getByText("portal-web")).toBeInTheDocument();
		expect(screen.getByText("portal-web").className).toContain("break-all");
		expect(screen.getByRole("list", { name: "Containers to remove" })).toBeInTheDocument();
		expect(screen.getByText("ams-edge-01 · exited")).toBeInTheDocument();
		expect(screen.getByText("ams-edge-01 · restarting")).toBeInTheDocument();
	});

	it("sums the volumes of the lot in one line without listing every hash", () => {
		mockBulkPreview.mockReturnValue(
			ready(
				containerPreview({
					volumes: {
						deletable: 2,
						protected: 1,
						items: [
							{ id: "v1", name: HASH, eligible: true, reason: "" },
							{ id: "v2", name: "b".repeat(64), eligible: true, reason: "" },
							{ id: "v3", name: "shared-data", eligible: false, reason: "in use by api" },
						],
					},
				}),
			),
		);
		renderBulk();
		expect(rowValue("Volumes")).toHaveTextContent("2 exclusive · kept · 1 in use · kept");
		expect(screen.queryByText(HASH)).not.toBeInTheDocument();
		expect(screen.queryByText("shared-data")).not.toBeInTheDocument();
	});

	it("says the exclusive volumes of the lot will be removed once the option is checked", () => {
		mockBulkPreview.mockReturnValue(
			ready(
				containerPreview({
					volumes: {
						deletable: 2,
						protected: 0,
						items: [
							{ id: "v1", name: HASH, eligible: true, reason: "" },
							{ id: "v2", name: "b".repeat(64), eligible: true, reason: "" },
						],
					},
				}),
			),
		);
		renderBulk();
		fireEvent.click(screen.getByRole("checkbox", { name: /Remove exclusive volumes from host/ }));
		expect(rowValue("Volumes")).toHaveTextContent("2 exclusive · will be removed");
	});

	it("blocks Remove and shows Retry when the bulk preview fails", () => {
		mockBulkPreview.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch: vi.fn(),
		});
		renderBulk();
		expect(screen.getByText("Couldn't load removal impact.")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Remove 3" })).toBeDisabled();
	});
});

describe("CascadeDeleteDialog volume", () => {
	it("titles the dialog with the volume and lists the impact rows", () => {
		mockBulkPreview.mockReturnValue(ready(undefined));
		mockSinglePreview.mockReturnValue(
			ready({
				entity: { id: "v1", name: "pg-data", type: "volume" },
				impact: {
					backup_policies: { deletable: 1, protected: 0 },
					backup_records: { deletable: 3, protected: 0 },
				},
				in_use_by: ["api-web-1", "api-web-2"],
			}),
		);
		render(
			<CascadeDeleteDialog
				open={true}
				onOpenChange={vi.fn()}
				entityType="volume"
				entityId="v1"
				entityName="pg-data"
				serverName="TakeFlow PROD"
				onConfirm={vi.fn()}
			/>,
		);
		expect(screen.getByText("Remove pg-data?")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Close" })).toHaveClass("text-subtle");
		expect(screen.getByText("Named volume · TakeFlow PROD")).toBeInTheDocument();
		expect(rowValue("Used by")).toHaveTextContent("api-web-1, api-web-2");
		expect(rowValue("Backup policies")).toHaveTextContent("1");
		expect(rowValue("Backup records")).toHaveTextContent("3");
		expect(
			screen.getByText(
				"Docker deletes the volume and the data in it from the host. This can't be undone.",
			),
		).toBeInTheDocument();
	});

	it("says when nothing is attached to an anonymous volume", () => {
		mockBulkPreview.mockReturnValue(ready(undefined));
		mockSinglePreview.mockReturnValue(
			ready({
				entity: { id: "v1", name: HASH, type: "volume" },
				impact: {
					backup_policies: { deletable: 0, protected: 0 },
					backup_records: { deletable: 0, protected: 0 },
				},
				in_use_by: null,
			}),
		);
		render(
			<CascadeDeleteDialog
				open={true}
				onOpenChange={vi.fn()}
				entityType="volume"
				entityId="v1"
				entityName="a0d0bb598dc0"
				serverName="TakeFlow PROD"
				anonymous
				onConfirm={vi.fn()}
			/>,
		);

		expect(screen.getByText("Anonymous volume · TakeFlow PROD")).toBeInTheDocument();
		expect(rowValue("Used by")).toHaveTextContent("No containers");
		expect(rowValue("Backup policies")).toHaveTextContent("None");
		expect(rowValue("Backup records")).toHaveTextContent("None");
		expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
	});

	it("keeps the cascade option and the confirm copy", () => {
		mockBulkPreview.mockReturnValue(ready(undefined));
		mockSinglePreview.mockReturnValue(
			ready({
				entity: { id: "v1", name: HASH, type: "volume" },
				impact: {
					backup_policies: { deletable: 0, protected: 0 },
					backup_records: { deletable: 2, protected: 0 },
				},
				in_use_by: null,
			}),
		);
		const onConfirm = vi.fn();
		render(
			<CascadeDeleteDialog
				open={true}
				onOpenChange={vi.fn()}
				entityType="volume"
				entityId="v1"
				entityName={HASH}
				onConfirm={onConfirm}
			/>,
		);
		expect(screen.getByRole("alertdialog").className).toContain("overflow-x-hidden");
		const keep = screen.getByRole("checkbox", {
			name: /Keep backup records \(detach from policy\)/,
		});
		expect(keep).toBeChecked();
		fireEvent.click(screen.getByRole("button", { name: "Remove volume" }));
		expect(onConfirm).toHaveBeenCalledWith({ keep_backup_records: true });
	});
});
