import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { PolicyDialog } from "@/components/backups/policy-dialog";
import { CascadeDeleteDialog } from "@/components/cascade-delete-dialog";
import { ResourceDialogContent } from "@/components/resource-dialog";
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

vi.mock("@/hooks/use-cascade-preview", () => ({
	useCascadePreview: () => ({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() }),
	useContainerCascadePreviews: () => ({
		data: undefined,
		isLoading: false,
		isError: false,
		refetch: vi.fn(),
	}),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupPolicies: () => ({ data: [] }),
	useCreatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdatePolicy: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-permissions", () => ({ useHasCapability: () => true }));

function RemoveVolume() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Remove data
			</button>
			<CascadeDeleteDialog
				open={open}
				onOpenChange={setOpen}
				entityType="volume"
				entityId="v1"
				entityName="data"
				serverName="TakeFlow PROD"
				onConfirm={vi.fn()}
			/>
		</>
	);
}

function AddBackup() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Add backup
			</button>
			<PolicyDialog open={open} onOpenChange={setOpen} serverID="s1" volumes={[]} hostApps={[]} />
		</>
	);
}

function OpenerDisables() {
	const [open, setOpen] = useState(false);
	const [left, setLeft] = useState(14);
	return (
		<>
			<main tabIndex={-1}>
				<button type="button" disabled={left === 0} onClick={() => setOpen(true)}>
					Prune {left}
				</button>
			</main>
			{open ? (
				<Dialog open onOpenChange={setOpen}>
					<ResourceDialogContent aria-describedby={undefined}>
						<DialogTitle>Prune images</DialogTitle>
						<button type="button" onClick={() => setLeft(0)}>
							Confirm
						</button>
					</ResourceDialogContent>
				</Dialog>
			) : null}
		</>
	);
}

function FromToast() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<ol data-sonner-toaster>
				<li>
					<button type="button" onClick={() => setOpen(true)}>
						Details
					</button>
				</li>
			</ol>
			<main tabIndex={-1} />
			{open ? (
				<Dialog open onOpenChange={setOpen}>
					<ResourceDialogContent aria-describedby={undefined}>
						<DialogTitle>Prune run</DialogTitle>
					</ResourceDialogContent>
				</Dialog>
			) : null}
		</>
	);
}

function FromMenu() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger>More</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem onSelect={() => setOpen(true)}>Remove network…</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			{open ? (
				<Dialog open onOpenChange={setOpen}>
					<ResourceDialogContent aria-describedby={undefined}>
						<DialogTitle>Remove edge?</DialogTitle>
						<button type="button">Cancel</button>
					</ResourceDialogContent>
				</Dialog>
			) : null}
		</>
	);
}

function OpenerLeaves() {
	const [open, setOpen] = useState(false);
	return (
		<main tabIndex={-1}>
			{open ? null : (
				<button type="button" onClick={() => setOpen(true)}>
					Remove 1
				</button>
			)}
			{open ? (
				<Dialog open onOpenChange={setOpen}>
					<ResourceDialogContent aria-describedby={undefined}>
						<DialogTitle>Remove 1 image</DialogTitle>
						<button type="button">Cancel</button>
					</ResourceDialogContent>
				</Dialog>
			) : null}
		</main>
	);
}

function DisablesItself() {
	const [open, setOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				New volume
			</button>
			<Dialog open={open} onOpenChange={setOpen}>
				<ResourceDialogContent aria-describedby={undefined}>
					<DialogTitle>New volume</DialogTitle>
					<button type="button" disabled={busy} onClick={() => setBusy(true)}>
						Create volume
					</button>
				</ResourceDialogContent>
			</Dialog>
		</>
	);
}

function ConfirmThenProgress() {
	const [step, setStep] = useState<"idle" | "confirm" | "progress">("idle");
	return (
		<>
			<button type="button" onClick={() => setStep("confirm")}>
				Prune dangling
			</button>
			{step === "confirm" ? (
				<Dialog open onOpenChange={() => setStep("idle")}>
					<ResourceDialogContent aria-describedby={undefined}>
						<DialogTitle>Prune images?</DialogTitle>
						<button type="button" onClick={() => setStep("progress")}>
							Prune
						</button>
					</ResourceDialogContent>
				</Dialog>
			) : null}
			{step === "progress" ? (
				<Dialog open onOpenChange={() => setStep("idle")}>
					<ResourceDialogContent aria-describedby={undefined}>
						<DialogTitle>Pruning images</DialogTitle>
						<button type="button">Close</button>
					</ResourceDialogContent>
				</Dialog>
			) : null}
		</>
	);
}

function AlwaysMounted() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Prune
			</button>
			<Dialog open={open} onOpenChange={setOpen}>
				<ResourceDialogContent aria-describedby={undefined}>
					<DialogTitle>Prune images?</DialogTitle>
					<button type="button">Cancel</button>
				</ResourceDialogContent>
			</Dialog>
		</>
	);
}

describe("focus return of resource dialogs", () => {
	it("goes back to the menu trigger when the dialog came from a menu", async () => {
		const user = userEvent.setup();
		render(<FromMenu />);

		await user.click(screen.getByRole("button", { name: "More" }));
		await user.click(screen.getByRole("menuitem", { name: "Remove network…" }));
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("button", { name: "More" })).toHaveFocus();
	});

	it("keeps the focus inside when the focused button is disabled", async () => {
		const user = userEvent.setup();
		render(<DisablesItself />);
		await user.click(screen.getByRole("button", { name: "New volume" }));

		await user.click(screen.getByRole("button", { name: "Create volume" }));
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("dialog")).toHaveFocus();
	});

	it("goes back to the first opener after a dialog that replaced another", async () => {
		const user = userEvent.setup();
		render(<ConfirmThenProgress />);

		await user.click(screen.getByRole("button", { name: "Prune dangling" }));
		await user.click(screen.getByRole("button", { name: "Prune" }));
		await new Promise((resolve) => setTimeout(resolve, 0));
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("button", { name: "Prune dangling" })).toHaveFocus();
	});

	it("does not scroll the page to give the focus back", async () => {
		const user = userEvent.setup();
		render(<AlwaysMounted />);
		const opener = screen.getByRole("button", { name: "Prune" });
		await user.click(opener);
		const focus = vi.spyOn(opener, "focus");

		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(focus).toHaveBeenCalledWith({ preventScroll: true });
	});

	it("falls back to the main area when the opener left the page", async () => {
		const user = userEvent.setup();
		render(<OpenerLeaves />);

		await user.click(screen.getByRole("button", { name: "Remove 1" }));
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("main")).toHaveFocus();
	});

	it("falls back to the main area when the opener got disabled", async () => {
		const user = userEvent.setup();
		render(<OpenerDisables />);

		await user.click(screen.getByRole("button", { name: "Prune 14" }));
		await user.click(screen.getByRole("button", { name: "Confirm" }));
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("main")).toHaveFocus();
	});

	it("does not give the focus back to a toast button", async () => {
		const user = userEvent.setup();
		render(<FromToast />);

		await user.click(screen.getByRole("button", { name: "Details" }));
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("main")).toHaveFocus();
	});

	it("goes back to the button of a dialog that stays mounted", async () => {
		const user = userEvent.setup();
		render(<AlwaysMounted />);

		await user.click(screen.getByRole("button", { name: "Prune" }));
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByRole("button", { name: "Prune" })).toHaveFocus();
	});

	it.each([
		["volume removal", RemoveVolume, "Remove data", "alertdialog"],
		["backup policy", AddBackup, "Add backup", "dialog"],
	])("goes back to the opener of the %s dialog", async (_name, Host, opener, role) => {
		const user = userEvent.setup();
		render(<Host />);

		await user.click(screen.getByRole("button", { name: opener }));
		expect(screen.getByRole(role)).toBeInTheDocument();
		await user.keyboard("{Escape}");
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.queryByRole(role)).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: opener })).toHaveFocus();
	});
});
