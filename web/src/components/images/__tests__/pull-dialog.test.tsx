import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pullKey, usePullStore, type PullJob } from "@/stores/pull-store";
import { PullDialog } from "../pull-dialog";

const mocks = vi.hoisted(() => ({
	servers: [
		{ id: "s1", name: "TakeFlow PROD", orchestrator: "docker", status: "online" },
		{ id: "s2", name: "TakeFlow DEV", orchestrator: "docker", status: "online" },
		{ id: "s3", name: "Servidor EVEO", orchestrator: "docker", status: "offline" },
		{ id: "s4", name: "host-only-e2e", orchestrator: "none", status: "online" },
	],
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: mocks.servers }),
}));

const fetchMock = vi.fn(() => new Promise<Response>(() => {}));

function job(serverID: string, extra: Partial<PullJob>): [string, PullJob] {
	return [
		pullKey(serverID, "nginx:1"),
		{
			serverID,
			ref: "nginx:1",
			phase: "pulling",
			layers: [],
			error: "",
			startedAt: 0,
			endedAt: null,
			announced: false,
			...extra,
		},
	];
}

const mb = 1024 * 1024;

describe("PullDialog", () => {
	beforeEach(() => {
		usePullStore.getState().reset();
		fetchMock.mockClear();
		vi.stubGlobal("fetch", fetchMock);
	});
	afterEach(() => vi.unstubAllGlobals());

	it("renders nothing until it is opened", () => {
		render(<PullDialog />);

		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("asks for the image and starts the pull on one server", async () => {
		const user = userEvent.setup();
		usePullStore.getState().open({ ref: "", serverIDs: ["s1"] });
		render(<PullDialog />);

		const dialog = screen.getByRole("dialog", { name: "Pull image" });
		expect(within(dialog).getByText("on TakeFlow PROD")).toBeInTheDocument();
		const submit = within(dialog).getByRole("button", { name: "Pull" });
		expect(submit).toBeDisabled();

		await user.type(within(dialog).getByRole("textbox", { name: "Image" }), " nginx:1 {Enter}");

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(usePullStore.getState().view).toEqual({ ref: "nginx:1", serverIDs: ["s1"] });
		expect(within(dialog).getByRole("textbox", { name: "Image" })).toBeDisabled();
	});

	it("shows the layers and keeps the pull when it moves to the background", async () => {
		const user = userEvent.setup();
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s1"] },
			jobs: Object.fromEntries([
				job("s1", {
					layers: [
						{ id: "a1b2c3d4e5f6", status: "Already exists", current: 0, total: 0 },
						{ id: "9f8e7d6c5b4a", status: "Pull complete", current: 10 * mb, total: 10 * mb },
						{ id: "3c4d5e6f7a8b", status: "Downloading", current: 10 * mb, total: 30 * mb },
						{ id: "0e1f2a3b4c5d", status: "Waiting", current: 0, total: 0 },
					],
				}),
			]),
		});
		render(<PullDialog />);

		expect(screen.getByText("Pulling · 2 of 4 layers done")).toBeInTheDocument();
		expect(screen.getByText("50%")).toBeInTheDocument();
		expect(screen.getByText("Already exists")).toBeInTheDocument();
		expect(screen.getByText("Pull complete")).toBeInTheDocument();
		expect(screen.getByText("10.0 MB / 30.0 MB")).toBeInTheDocument();
		expect(screen.getByText("Waiting")).toBeInTheDocument();
		expect(
			screen.getByText("Closing keeps the pull running; progress moves to a toast."),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Run in background" }));

		expect(usePullStore.getState().view).toBeNull();
		expect(usePullStore.getState().jobs[pullKey("s1", "nginx:1")]?.phase).toBe("pulling");
	});

	it("cancels the running pull", async () => {
		const user = userEvent.setup();
		usePullStore.getState().open({ ref: "nginx:1", serverIDs: ["s1"] });
		usePullStore.getState().start(["s1"], "nginx:1");
		render(<PullDialog />);

		await user.click(screen.getByRole("button", { name: "Cancel pull" }));

		expect(usePullStore.getState().jobs).toEqual({});
		expect(usePullStore.getState().view).toBeNull();
	});

	it("shows the error of a failed pull and retries it", async () => {
		const user = userEvent.setup();
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s1"] },
			jobs: Object.fromEntries([job("s1", { phase: "failed", error: "no space left on device" })]),
		});
		render(<PullDialog />);

		expect(screen.getByText("no space left on device")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Retry" }));

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(usePullStore.getState().jobs[pullKey("s1", "nginx:1")]?.phase).toBe("pulling");
	});

	it("never turns the focused cancel into another action when the pull ends", () => {
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s1"] },
			jobs: Object.fromEntries([job("s1", {})]),
		});
		render(<PullDialog />);
		const cancelButton = screen.getByRole("button", { name: "Cancel pull" });

		act(() =>
			usePullStore.setState({
				jobs: Object.fromEntries([job("s1", { phase: "done", endedAt: 1_000 })]),
			}),
		);

		expect(cancelButton).not.toBeInTheDocument();
	});

	it("says a queued server is queued, not pulling", () => {
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s1"] },
			jobs: Object.fromEntries([job("s1", { phase: "queued" })]),
		});
		render(<PullDialog />);

		expect(screen.getByText("Queued")).toBeInTheDocument();
		expect(screen.queryByText("Pulling")).not.toBeInTheDocument();
		expect(screen.getByText("Queued").previousElementSibling).toHaveClass("lucide-circle-dashed");
	});

	it("says which server a queued pull is waiting for", () => {
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s2"] },
			jobs: Object.fromEntries([job("s1", {}), job("s2", { phase: "queued" })]),
		});
		render(<PullDialog />);

		expect(
			screen.getByText("Waiting for the pull on TakeFlow PROD. One server at a time."),
		).toBeInTheDocument();
	});

	it("does not blame a pull of another image for the wait", () => {
		const [, other] = job("s1", { ref: "redis:7" });
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s2"] },
			jobs: Object.fromEntries([[pullKey("s1", "redis:7"), other], job("s2", { phase: "queued" })]),
		});
		render(<PullDialog />);

		expect(screen.getByText("Queued")).toBeInTheDocument();
		expect(screen.queryByText(/^Waiting for the pull on/)).not.toBeInTheDocument();
	});

	it("stops saying it waits once nothing on screen is queued", () => {
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s2"] },
			jobs: Object.fromEntries([job("s1", {}), job("s2", { phase: "done", endedAt: 1_000 })]),
		});
		render(<PullDialog />);

		expect(screen.queryByText(/^Waiting for the pull on/)).not.toBeInTheDocument();
	});

	it("cancels only the servers on screen", async () => {
		const user = userEvent.setup();
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s2"] },
			jobs: Object.fromEntries([job("s1", {}), job("s2", { phase: "queued" })]),
		});
		render(<PullDialog />);

		await user.click(screen.getByRole("button", { name: "Cancel pull" }));

		expect(Object.keys(usePullStore.getState().jobs)).toEqual([pullKey("s1", "nginx:1")]);
	});

	it("does not start a pull on a server that cannot take it", async () => {
		const user = userEvent.setup();
		usePullStore.getState().open({ ref: "", serverIDs: ["s3"] });
		render(<PullDialog />);

		await user.type(screen.getByRole("textbox", { name: "Image" }), "nginx:1{Enter}");

		expect(screen.getByRole("alert")).toHaveTextContent("Servidor EVEO: offline");
		expect(screen.getByRole("button", { name: "Pull" })).toBeDisabled();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("starts on the image field and moves to the background button once pulling", async () => {
		const user = userEvent.setup();
		usePullStore.getState().open({ ref: "", serverIDs: ["s1"] });
		render(<PullDialog />);

		expect(screen.getByRole("textbox", { name: "Image" })).toHaveFocus();
		await user.keyboard("nginx:1{Enter}");

		expect(screen.getByRole("button", { name: "Run in background" })).toHaveFocus();
	});

	it("says which servers of a fleet pull are still waiting", () => {
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s1", "s2"], fleet: true },
			jobs: Object.fromEntries([job("s1", { phase: "pulling" }), job("s2", { phase: "queued" })]),
		});
		render(<PullDialog />);

		expect(screen.getByText("Queued")).toBeInTheDocument();
		expect(screen.getByText("1 pulling · 1 queued")).toBeInTheDocument();
		expect(screen.queryByText(/^Waiting for the pull on/)).not.toBeInTheDocument();
		expect(screen.getByRole("dialog").querySelector(".animate-spin")?.parentElement).toHaveClass(
			"size-3.5",
			"overflow-hidden",
		);
		expect(screen.getByRole("button", { name: "Run in background" })).toBeInTheDocument();
	});

	it("lists the servers that cannot take the pull after the ones that can", () => {
		usePullStore.getState().open({ ref: "", serverIDs: ["s3", "s1", "s4", "s2"], fleet: true });
		render(<PullDialog />);

		expect(screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"))).toEqual([
			"TakeFlow PROD",
			"TakeFlow DEV",
			"Servidor EVEO",
			"host-only-e2e",
		]);
	});

	it("lets the fleet pull skip servers that cannot take it", async () => {
		const user = userEvent.setup();
		usePullStore.getState().open({ ref: "", serverIDs: ["s1", "s2", "s3", "s4"], fleet: true });
		render(<PullDialog />);

		expect(screen.getByText("on 2 servers")).toBeInTheDocument();
		expect(screen.getByRole("checkbox", { name: "Servidor EVEO" })).toBeDisabled();
		expect(screen.getByRole("checkbox", { name: "host-only-e2e" })).toBeDisabled();
		expect(screen.getByText("offline")).toBeInTheDocument();
		expect(screen.getByText("host only · no Docker")).toBeInTheDocument();

		await user.click(screen.getByRole("checkbox", { name: "TakeFlow DEV" }));
		expect(screen.getByText("on 1 server")).toBeInTheDocument();
		await user.type(screen.getByRole("textbox", { name: "Image" }), "nginx:1");
		await user.click(screen.getByRole("button", { name: "Pull" }));

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(Object.keys(usePullStore.getState().jobs)).toEqual([pullKey("s1", "nginx:1")]);
	});

	it("reports the result of each server of a fleet pull", () => {
		usePullStore.setState({
			view: { ref: "nginx:1", serverIDs: ["s1", "s2", "s3", "s4"], fleet: true },
			jobs: Object.fromEntries([
				job("s1", { phase: "done", startedAt: 1_000, endedAt: 42_000 }),
				job("s2", {
					layers: [{ id: "a", status: "Downloading", current: 251 * mb, total: 392 * mb }],
				}),
				job("s3", { phase: "failed", error: "server is not connected" }),
			]),
		});
		render(<PullDialog />);

		expect(screen.getByText("1 done · 1 pulling · 1 failed")).toBeInTheDocument();
		expect(screen.getByText("Done · 41 s")).toBeInTheDocument();
		expect(screen.getByText("64% · 251 / 392 MB")).toBeInTheDocument();
		expect(screen.getByText("server is not connected")).toBeInTheDocument();
		expect(screen.getByText("host only · no Docker")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Run in background" })).toBeInTheDocument();
	});
});
