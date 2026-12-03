import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RemoveImageDialog } from "../remove-image-dialog";

describe("RemoveImageDialog", () => {
	it("explains what leaves the host before removing", async () => {
		const user = userEvent.setup();
		const onConfirm = vi.fn();
		render(
			<RemoveImageDialog
				image={{ name: "checkout:1.41", serverName: "TakeFlow PROD", size: 980 * 1024 ** 2 }}
				onClose={vi.fn()}
				onConfirm={onConfirm}
			/>,
		);

		expect(screen.getByRole("dialog", { name: "Remove checkout:1.41?" })).toBeInTheDocument();
		expect(screen.getByText("TakeFlow PROD · 980 MB · unused")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Docker deletes the image and all its tags from TakeFlow PROD. No container uses it; pull it again if you need it back.",
			),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Remove image" }));

		expect(onConfirm).toHaveBeenCalledTimes(1);
	});

	it("stays closed without an image", () => {
		render(<RemoveImageDialog image={null} onClose={vi.fn()} onConfirm={vi.fn()} />);

		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});
});
