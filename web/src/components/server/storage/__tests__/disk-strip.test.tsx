import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DiskStrip } from "../disk-strip";

const GB = 1024 ** 3;
const TB = 1024 ** 4;
const MB = 1024 ** 2;

const disk = {
	partitions: [
		{
			mountpoint: "/",
			device: "/dev/nvme0n1p2",
			fstype: "ext4",
			total: 1.8 * TB,
			used: 180 * GB,
			available: 1.6 * TB,
			percent: 10,
		},
		{
			mountpoint: "/data",
			device: "/dev/sdb1",
			fstype: "xfs",
			total: 3.6 * TB,
			used: 1.1 * TB,
			available: 2.5 * TB,
			percent: 30.6,
		},
	],
	sampled_at: "",
	io: [
		{ at: "a", read_bytes_per_sec: 2 * MB, write_bytes_per_sec: 1 * MB },
		{ at: "b", read_bytes_per_sec: 12.4 * MB, write_bytes_per_sec: 4.1 * MB },
	],
};

describe("DiskStrip", () => {
	it("shows partitions, disk throughput and what is unused", async () => {
		const user = userEvent.setup();
		const onReview = vi.fn();
		render(
			<DiskStrip
				disk={disk}
				unused={{ count: 34, size: 9.8 * GB, volumes: 7 }}
				onReview={onReview}
			/>,
		);

		expect(screen.getByText("Disk /")).toBeInTheDocument();
		expect(screen.getByText("10%")).toBeInTheDocument();
		expect(screen.getByText("180 GB of 1.8 TB · 1.6 TB free · ext4 nvme0n1p2")).toBeInTheDocument();
		expect(screen.getByText("Disk /data")).toBeInTheDocument();
		expect(screen.getByText("31%")).toBeInTheDocument();
		expect(screen.getByText("16.5 MB/s")).toBeInTheDocument();
		expect(screen.getByText("read 12.4 · write 4.1 MB/s · last 60 min")).toBeInTheDocument();
		expect(screen.getByText("9.8 GB")).toBeInTheDocument();
		expect(screen.getByText("34 images · plus 7 unused volumes")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Review cleanup" }));

		expect(onReview).toHaveBeenCalled();
	});

	it("keeps the unused summary without disk samples or manage rights", () => {
		render(<DiskStrip disk={undefined} unused={{ count: 1, size: MB, volumes: 0 }} />);

		expect(screen.queryByText(/^Disk/)).not.toBeInTheDocument();
		expect(screen.getByText("1 image")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: "Review cleanup" })).not.toBeInTheDocument();
	});

	it("pairs the segments in two columns on medium screens", () => {
		const { container } = render(<DiskStrip disk={disk} unused={null} />);

		expect(container.firstElementChild).toHaveClass("md:grid-cols-2", "xl:flex");
		expect(screen.getByText("Disk I/O").closest(".xl\\:flex-1")).toHaveClass("xl:min-w-[200px]");
	});

	it("says disk usage couldn't load and retries it", async () => {
		const user = userEvent.setup();
		const onRetry = vi.fn();
		render(<DiskStrip disk={undefined} unused={null} failed onRetry={onRetry} />);

		expect(screen.getByText("Couldn't load disk usage")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(onRetry).toHaveBeenCalled();
	});

	it("says when the last hour has no disk samples", () => {
		const view = render(
			<DiskStrip disk={{ partitions: [], io: [], sampled_at: "" }} unused={null} />,
		);
		expect(screen.getByText("No disk samples in the last hour")).toBeInTheDocument();

		view.rerender(<DiskStrip disk={{ ...disk, io: [] }} unused={null} />);
		expect(screen.getByText("No samples in the last 60 min")).toBeInTheDocument();
	});

	it("renders nothing without anything to show", () => {
		const { container } = render(<DiskStrip disk={undefined} unused={null} />);

		expect(container).toBeEmptyDOMElement();
	});
});
