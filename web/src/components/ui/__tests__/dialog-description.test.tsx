import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogTitle,
} from "../alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../dialog";

describe("dialog descriptions", () => {
	it("lets an alert dialog break a long unspaced reference instead of overflowing", () => {
		render(
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Update container?</AlertDialogTitle>
					<AlertDialogDescription>pull the image</AlertDialogDescription>
				</AlertDialogContent>
			</AlertDialog>,
		);

		expect(screen.getByText("pull the image")).toHaveClass("wrap-anywhere");
	});

	it("lets a dialog break a long unspaced reference instead of overflowing", () => {
		render(
			<Dialog open>
				<DialogContent>
					<DialogTitle>Update history</DialogTitle>
					<DialogDescription>server and image</DialogDescription>
				</DialogContent>
			</Dialog>,
		);

		expect(screen.getByText("server and image")).toHaveClass("wrap-anywhere");
	});
});
