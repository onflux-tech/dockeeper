import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BatchProgressDialog } from "../batch-progress-dialog";

const mockCancelMutate = vi.fn();
let mockIsComplete = false;
let mockCanManage = true;

vi.mock("@/hooks/use-batch", () => ({
	useBatchProgress: () => ({
		progress: [
			{
				job_id: "job-1",
				container_id: "c1",
				status: "success",
				total: 2,
				completed: 1,
				succeeded: 1,
				failed: 0,
				cancelled: 0,
				job_status: mockIsComplete ? "completed" : "running",
			},
		],
		latestProgress: {
			job_id: "job-1",
			container_id: "c1",
			status: "success",
			total: 2,
			completed: 1,
			succeeded: 1,
			failed: 0,
			cancelled: 0,
			job_status: mockIsComplete ? "completed" : "running",
		},
		isComplete: mockIsComplete,
	}),
	useBatchCancel: () => ({
		mutate: mockCancelMutate,
		isPending: false,
	}),
	buildItemStatusMap: () => new Map([["c1", { status: "success" }]]),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => mockCanManage,
}));

describe("BatchProgressDialog", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockIsComplete = false;
		mockCanManage = true;
	});

	it("renders Cancel remaining while running and calls cancel mutation", () => {
		render(
			<BatchProgressDialog
				jobId="job-1"
				action="restart"
				open={true}
				onOpenChange={vi.fn()}
				containerNames={new Map([["c1", "api-web"]])}
			/>,
		);

		const cancelBtn = screen.getByRole("button", { name: "Cancel remaining" });
		fireEvent.click(cancelBtn);
		expect(mockCancelMutate).toHaveBeenCalledWith("job-1");
	});

	it("hides Cancel remaining and shows Close when complete", () => {
		mockIsComplete = true;
		render(
			<BatchProgressDialog
				jobId="job-1"
				action="restart"
				open={true}
				onOpenChange={vi.fn()}
			/>,
		);

		expect(screen.queryByRole("button", { name: "Cancel remaining" })).not.toBeInTheDocument();
		expect(screen.getAllByRole("button", { name: "Close" }).length).toBeGreaterThanOrEqual(1);
	});

	it("hides Cancel remaining when user lacks containers.manage", () => {
		mockCanManage = false;
		render(
			<BatchProgressDialog
				jobId="job-1"
				action="restart"
				open={true}
				onOpenChange={vi.fn()}
			/>,
		);

		expect(screen.queryByRole("button", { name: "Cancel remaining" })).not.toBeInTheDocument();
	});
});
