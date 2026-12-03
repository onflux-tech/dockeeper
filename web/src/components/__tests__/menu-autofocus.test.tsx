import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { PullDialog } from "@/components/images/pull-dialog";
import { CreateNetworkDialog } from "@/components/networks/create-network-dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreateVolumeDialog } from "@/components/volumes/create-volume-dialog";
import { usePullStore } from "@/stores/pull-store";

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [{ id: "s1", name: "TakeFlow PROD", orchestrator: "docker", status: "online" }],
	}),
}));
vi.mock("@/hooks/use-volumes", () => ({
	useCreateVolume: () => ({ mutate: vi.fn(), isPending: false }),
	useRemoveVolumeByName: () => ({ mutate: vi.fn() }),
	useServerVolumes: () => ({ data: [] }),
}));
vi.mock("@/hooks/use-networks", () => ({
	useCreateNetwork: () => ({ mutate: vi.fn(), isPending: false }),
	useRemoveNetworkByName: () => ({ mutate: vi.fn() }),
	useServerNetworks: () => ({ data: [] }),
}));

function FromMenu({ dialog }: { dialog: (close: () => void) => ReactNode }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger>New</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem
						onSelect={() => {
							usePullStore.getState().open({ ref: "", serverIDs: ["s1"] });
							setOpen(true);
						}}
					>
						Open
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			{open ? dialog(() => setOpen(false)) : null}
		</>
	);
}

describe("dialogs opened from a menu", () => {
	it.each([
		[
			"volume",
			"Name",
			(close: () => void) => <CreateVolumeDialog open onOpenChange={close} serverID="s1" />,
		],
		[
			"network",
			"Name",
			(close: () => void) => <CreateNetworkDialog open onOpenChange={close} serverID="s1" />,
		],
		["pull", "Image", () => <PullDialog />],
	])("starts typing in the first field of the %s dialog", async (_name, field, dialog) => {
		usePullStore.getState().reset();
		const user = userEvent.setup();
		render(<FromMenu dialog={dialog} />);

		await user.click(screen.getByRole("button", { name: "New" }));
		await user.click(screen.getByRole("menuitem", { name: "Open" }));

		await waitFor(() =>
			expect(screen.getByRole("textbox", { name: new RegExp(`^${field}`) })).toHaveFocus(),
		);
	});
});
