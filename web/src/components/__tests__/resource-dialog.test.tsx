import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Eraser } from "lucide-react";
import { describe, expect, it } from "vitest";
import { Dialog } from "@/components/ui/dialog";
import { ResourceDialogContent, ResourceDialogHeader } from "../resource-dialog";

function Opener() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Prune
			</button>
			{open ? (
				<Dialog open onOpenChange={setOpen}>
					<ResourceDialogContent>
						<ResourceDialogHeader
							icon={Eraser}
							title="Prune images?"
							description="Servers"
							onClose={() => setOpen(false)}
						/>
					</ResourceDialogContent>
				</Dialog>
			) : null}
		</>
	);
}

describe("ResourceDialogContent", () => {
	it("gives the focus back to what opened it", async () => {
		const user = userEvent.setup();
		render(<Opener />);

		await user.click(screen.getByRole("button", { name: "Prune" }));
		await user.keyboard("{Escape}");

		await screen.findByRole("button", { name: "Prune" });
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(screen.getByRole("button", { name: "Prune" })).toHaveFocus();
	});
});
