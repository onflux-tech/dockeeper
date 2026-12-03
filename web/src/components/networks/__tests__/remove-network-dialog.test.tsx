import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RemoveNetworkDialog } from "../remove-network-dialog";

vi.mock("@/hooks/use-networks", () => ({
	useRemoveNetwork: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

const network = { id: "n1", name: "edge", driver: "bridge", subnet: "" } as never;

describe("RemoveNetworkDialog", () => {
	it("says why the connected containers are unknown", () => {
		render(
			<RemoveNetworkDialog
				network={network}
				serverName="TakeFlow PROD"
				connected={null}
				unknownReason="Couldn't load containers"
				onClose={vi.fn()}
			/>,
		);

		expect(screen.getByText("Couldn't load containers")).toBeInTheDocument();
		expect(screen.queryByText(/containers\.view/)).not.toBeInTheDocument();
	});
});
