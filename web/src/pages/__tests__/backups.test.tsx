import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCan = vi.fn<(capability: string) => boolean>();
const mockUpdate = vi.fn();
const mockPolicies = vi.hoisted(() => ({ empty: false }));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => mockCan(capability),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string) => {
		if (name === "servers") throw new Error("servers must come from the route");
		if (name === "backup_policies" && !mockPolicies.empty) {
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
	useServers: () => ({
		data: [
			{ id: "s2", hostname: "zeta" },
			{ id: "s3", name: "pending-node", hostname: "" },
			{ id: "s1", hostname: "edge-west" },
		],
		isLoading: false,
	}),
}));

vi.mock("@/hooks/use-backups", () => ({
	useDeletePolicy: () => ({ mutate: vi.fn(), isPending: false }),
	useTriggerBackup: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdatePolicy: () => ({ mutate: mockUpdate, isPending: false }),
}));

vi.mock("@/components/backups/policy-dialog", () => ({ PolicyDialog: () => null }));
vi.mock("@/components/backups/records-table", () => ({ RecordsTable: () => null }));

import BackupsPage from "../backups";

function renderPage() {
	return render(
		<MemoryRouter>
			<BackupsPage />
		</MemoryRouter>,
	);
}

describe("BackupsPage", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockCan.mockImplementation(() => true);
		mockPolicies.empty = false;
	});

	it.each([
		{ capability: true, hint: "Select a server to create one." },
		{ capability: false, hint: "" },
	])("hints at creating a policy only with backups.manage: $capability", ({ capability, hint }) => {
		mockPolicies.empty = true;
		mockCan.mockImplementation((name) => name !== "backups.manage" || capability);
		renderPage();

		expect(screen.getByText(/No backup policies found/)).toHaveTextContent(
			`No backup policies found. ${hint}`.trim(),
		);
		expect(screen.queryByText(/create one/) !== null).toBe(capability);
	});

	it("names the policy server from the route list", () => {
		renderPage();

		expect(screen.getByRole("cell", { name: "edge-west" })).toBeInTheDocument();
	});

	it("orders the server filter by hostname", async () => {
		const user = userEvent.setup();
		renderPage();

		await user.click(screen.getAllByRole("combobox")[0]);
		const options = await screen.findAllByRole("option");

		expect(options.map((option) => option.textContent)).toEqual([
			"All Servers",
			"edge-west",
			"pending-node",
			"zeta",
		]);
	});

	it("keeps the write controls for who can manage backups", async () => {
		const user = userEvent.setup();
		renderPage();

		expect(screen.getByRole("button", { name: "New Policy" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Policy actions" })).toBeInTheDocument();
		await user.click(screen.getByText("Enabled"));
		expect(mockUpdate).toHaveBeenCalledTimes(1);
	});

	it("is read only without backups.manage", async () => {
		mockCan.mockImplementation((capability) => capability !== "backups.manage");
		const user = userEvent.setup();
		renderPage();

		expect(screen.getByRole("cell", { name: "edge-west" })).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "New Policy" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Policy actions" })).not.toBeInTheDocument();
		await user.click(screen.getByText("Enabled"));
		expect(mockUpdate).not.toHaveBeenCalled();
		expect(mockCan).toHaveBeenCalledWith("backups.manage");
	});
});
