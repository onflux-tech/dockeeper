import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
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

describe("CascadeDeleteDialog bulk container preview", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockSinglePreview.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});
	});

	it("uses useContainerCascadePreviews when entityIds has multiple containers", () => {
		mockBulkPreview.mockReturnValue({
			data: {
				entity: { id: "c1,c2", name: "2 containers", type: "container" },
				impact: {
					alert_rules: { deletable: 3, protected: 0 },
					volumes: {
						deletable: 1,
						protected: 0,
						items: [{ id: "v1", name: "pgdata", eligible: true, reason: "" }],
					},
					notification_logs: { deletable: 2, protected: 0 },
					backup_policies: { deletable: 1, protected: 0 },
					terminal_sessions: { deletable: 0, protected: 0 },
					metrics_records: { deletable: 15, protected: 0 },
				},
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		});

		render(
			<CascadeDeleteDialog
				open={true}
				onOpenChange={vi.fn()}
				entityType="container"
				entityId="c1"
				entityIds={["c1", "c2"]}
				entityName="2 containers"
				onConfirm={vi.fn()}
			/>,
		);

		expect(mockBulkPreview).toHaveBeenCalledWith(["c1", "c2"], true);
		expect(screen.getByText("Alert rules")).toBeInTheDocument();
		expect(screen.getByText(/3\s*to delete/i)).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Remove" })).not.toBeDisabled();
	});

	it("blocks Remove and shows Retry when bulk preview fails", () => {
		mockBulkPreview.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch: vi.fn(),
		});

		render(
			<CascadeDeleteDialog
				open={true}
				onOpenChange={vi.fn()}
				entityType="container"
				entityId="c1"
				entityIds={["c1", "c2"]}
				entityName="2 containers"
				onConfirm={vi.fn()}
			/>,
		);

		expect(screen.getByText("Couldn't load removal impact.")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
	});
});
