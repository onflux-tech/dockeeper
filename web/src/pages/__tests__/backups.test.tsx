import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		if (name === "servers") throw new Error("servers must come from the route");
		if (name === "backup_policies") {
			return {
				data: {
					items: [
						{
							id: "p1",
							server: "s1",
							target_type: "volume",
							volume: "data",
							schedule: "0 3 * * *",
							retention_days: 7,
							s3_bucket: "backups",
							enabled: true,
						},
					],
					totalItems: 1,
					totalPages: 1,
				},
				isLoading: false,
			};
		}
		return { data: { items: [], totalItems: 0, totalPages: 0 }, isLoading: false };
	},
}));

vi.mock("@/hooks/use-realtime", () => ({ useRealtime: vi.fn() }));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: [{ id: "s1", hostname: "edge-west" }], isLoading: false }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useDeletePolicy: () => ({ mutate: vi.fn(), isPending: false }),
	useTriggerBackup: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/components/backups/policy-dialog", () => ({ PolicyDialog: () => null }));
vi.mock("@/components/backups/records-table", () => ({ RecordsTable: () => null }));

import BackupsPage from "../backups";

describe("BackupsPage", () => {
	it("names the policy server from the route list", () => {
		render(
			<MemoryRouter>
				<BackupsPage />
			</MemoryRouter>,
		);

		expect(screen.getByRole("cell", { name: "edge-west" })).toBeInTheDocument();
	});
});
