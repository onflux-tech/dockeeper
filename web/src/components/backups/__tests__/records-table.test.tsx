import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BackupRecordRecord } from "@/types/pocketbase";

const mockCan = vi.fn<(capability: string) => boolean>();

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => mockCan(capability),
}));

vi.mock("@/hooks/use-backups", () => ({
	useRestoreBackup: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { RecordsTable } from "../records-table";

const records = [
	{
		id: "r1",
		status: "success",
		target_label: "prod-uploads",
		size: 1024,
		s3_key: "backups/r1.tar.gz",
		started_at: "2026-12-01 10:00:00",
		completed_at: "2026-12-01 10:01:00",
	},
] as unknown as BackupRecordRecord[];

describe("RecordsTable", () => {
	it("offers restore to who can manage backups", () => {
		mockCan.mockImplementation(() => true);
		render(<RecordsTable records={records} isLoading={false} />);

		expect(screen.getByTitle("Restore this backup")).toBeInTheDocument();
		expect(mockCan).toHaveBeenCalledWith("backups.manage");
	});

	it("hides restore without backups.manage", () => {
		mockCan.mockImplementation((capability) => capability !== "backups.manage");
		render(<RecordsTable records={records} isLoading={false} />);

		expect(screen.getByText("prod-uploads")).toBeInTheDocument();
		expect(screen.queryByTitle("Restore this backup")).not.toBeInTheDocument();
	});
});
