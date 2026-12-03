import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCleanupStore, type CleanupRun, type StepState } from "@/stores/cleanup-store";
import { RemovalProgressDialog } from "../removal-progress-dialog";

const step = (id: string, state: StepState, error = "") => ({
	kind: "image" as const,
	server: { id: "s1", name: "TakeFlow PROD" },
	image: { id, name: `api:${id}`, size: 1024 },
	reclaimed: 0,
	state,
	error,
});

const run = (steps: ReturnType<typeof step>[], finished: boolean): CleanupRun => ({
	id: "remove",
	kind: "remove",
	steps,
	finished,
	announced: false,
});

describe("RemovalProgressDialog", () => {
	const cancelRemaining = vi.fn();
	const retry = vi.fn();

	beforeEach(() => {
		useCleanupStore.setState({ cancelRemaining, retry, runs: {}, view: null });
		cancelRemaining.mockClear();
		retry.mockClear();
	});

	it("shows the batch as it runs and cancels what is queued", async () => {
		const user = userEvent.setup();
		render(
			<RemovalProgressDialog
				run={run([step("1", "done"), step("2", "running"), step("3", "pending")], false)}
			/>,
		);

		expect(screen.getByRole("dialog", { name: "Remove 3 images" })).toBeInTheDocument();
		expect(screen.getByText("Processing 1 of 3")).toBeInTheDocument();
		expect(document.querySelector("li .animate-spin")?.parentElement).toHaveClass(
			"overflow-hidden",
		);
		expect(screen.getByText("33%")).toBeInTheDocument();
		expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "33");
		for (const label of ["removed", "removing…", "queued"]) {
			expect(screen.getByText(label)).toBeInTheDocument();
		}

		await user.click(screen.getByRole("button", { name: "Cancel remaining" }));
		expect(cancelRemaining).toHaveBeenCalledWith("remove");
	});

	it("never turns the focused retry into another action", () => {
		const { rerender } = render(
			<RemovalProgressDialog run={run([step("1", "failed", "boom")], true)} />,
		);
		const retryButton = screen.getByRole("button", { name: "Retry failed" });

		rerender(
			<RemovalProgressDialog run={run([step("1", "running"), step("2", "pending")], false)} />,
		);

		expect(retryButton).not.toBeInTheDocument();
	});

	it("counts only what is still going to run", () => {
		render(
			<RemovalProgressDialog
				run={run([step("1", "running"), step("2", "cancelled"), step("3", "cancelled")], false)}
			/>,
		);

		expect(screen.getByText("Processing 0 of 1")).toBeInTheDocument();
		expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
	});

	it("reports each failure and retries them", async () => {
		const user = userEvent.setup();
		render(
			<RemovalProgressDialog
				run={run([step("1", "done"), step("2", "failed", "image is in use")], true)}
			/>,
		);

		expect(screen.getByRole("dialog", { name: "Removed 1 of 2" })).toBeInTheDocument();
		expect(screen.getByText("1 removed, 1 failed")).toBeInTheDocument();
		expect(screen.getByText("image is in use")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry failed" }));
		expect(retry).toHaveBeenCalledWith("remove");
	});
});
