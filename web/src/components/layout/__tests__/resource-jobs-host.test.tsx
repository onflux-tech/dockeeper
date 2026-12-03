import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCleanupStore, type CleanupRun } from "@/stores/cleanup-store";
import { pullKey, usePullStore, type PullJob } from "@/stores/pull-store";
import { ResourceJobsHost } from "../resource-jobs-host";

const mocks = vi.hoisted(() => ({
	toast: Object.assign(vi.fn(), {
		dismiss: vi.fn(),
		success: vi.fn(),
		error: vi.fn(),
	}),
}));

vi.mock("sonner", () => ({ toast: mocks.toast }));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [
			{ id: "s1", name: "TakeFlow PROD" },
			{ id: "s2", name: "TakeFlow DEV" },
			{ id: "s3", name: "Servidor EVEO" },
		],
	}),
}));

vi.mock("@/components/images/pull-dialog", () => ({ PullDialog: () => null }));

vi.mock("@/components/server/storage/review-cleanup-dialog", () => ({
	ReviewCleanupDialog: ({ serverID }: { serverID: string }) => <p>review {serverID}</p>,
	CleanupRunDialog: ({ runID }: { runID: string }) => <p>run {runID}</p>,
}));

function job(serverID: string, extra: Partial<PullJob> = {}): [string, PullJob] {
	return [
		pullKey(serverID, "nginx:1"),
		{
			serverID,
			ref: "nginx:1",
			phase: "pulling",
			layers: [{ id: "a", status: "Downloading", current: 64, total: 100 }],
			error: "",
			startedAt: 0,
			endedAt: null,
			announced: false,
			...extra,
		},
	];
}

function renderHostView(client = new QueryClient()) {
	return render(
		<QueryClientProvider client={client}>
			<MemoryRouter>
				<ResourceJobsHost />
			</MemoryRouter>
		</QueryClientProvider>,
	);
}

function renderHost() {
	const client = new QueryClient();
	const invalidate = vi.spyOn(client, "invalidateQueries");
	renderHostView(client);
	return invalidate;
}

const jobs = (...entries: [string, PullJob][]) => {
	act(() => usePullStore.setState({ jobs: Object.fromEntries(entries) }));
};

describe("ResourceJobsHost", () => {
	beforeEach(() => {
		usePullStore.getState().reset();
		useCleanupStore.getState().reset();
		vi.clearAllMocks();
	});

	it("moves a running pull to a toast with a way back", () => {
		renderHost();
		jobs(job("s1"));

		expect(mocks.toast).toHaveBeenLastCalledWith(
			"Pulling nginx:1",
			expect.objectContaining({ id: "pull:nginx:1", description: "TakeFlow PROD · 64%" }),
		);

		const options = mocks.toast.mock.lastCall?.[1] as { action: { onClick: () => void } };
		act(() => options.action.onClick());

		expect(usePullStore.getState().view).toEqual({
			ref: "nginx:1",
			serverIDs: ["s1"],
			fleet: false,
		});
		expect(mocks.toast.dismiss).toHaveBeenCalledWith("pull:nginx:1");
	});

	it("summarises a pull on several servers and announces the result once", () => {
		const invalidate = renderHost();
		jobs(
			job("s1", { phase: "done" }),
			job("s2"),
			job("s3", { phase: "failed", error: "server is not connected" }),
		);

		expect(mocks.toast).toHaveBeenLastCalledWith(
			"Pulling nginx:1",
			expect.objectContaining({ description: "3 servers · 1 done, 1 failed" }),
		);

		jobs(
			job("s1", { phase: "done" }),
			job("s2", { phase: "done" }),
			job("s3", { phase: "failed", error: "server is not connected" }),
		);

		expect(mocks.toast.error).toHaveBeenCalledTimes(1);
		expect(mocks.toast.error).toHaveBeenCalledWith(
			"Pull finished with errors",
			expect.objectContaining({
				description: "nginx:1 · 2 of 3 servers",
				duration: Number.POSITIVE_INFINITY,
			}),
		);
		expect(mocks.toast.dismiss).toHaveBeenCalledWith("pull:nginx:1");
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["images-list"] });
		expect(usePullStore.getState().jobs[pullKey("s3", "nginx:1")]?.announced).toBe(true);
	});

	it("takes the old pull result down when the pull starts again", () => {
		renderHost();
		jobs(job("s1"));
		jobs(job("s1", { phase: "failed", error: "boom" }));
		const first = (mocks.toast.error.mock.lastCall?.[1] as { id: string }).id;

		jobs(job("s1"));

		expect(mocks.toast.dismiss).toHaveBeenCalledWith(first);
		jobs(job("s1", { phase: "done" }));
		expect((mocks.toast.success.mock.lastCall?.[1] as { id: string }).id).not.toBe(first);
	});

	it("counts the queued servers of a fleet pull as running", () => {
		renderHost();
		jobs(job("s1", { phase: "done" }), job("s2", { phase: "queued", layers: [] }));

		expect(mocks.toast).toHaveBeenLastCalledWith(
			"Pulling nginx:1",
			expect.objectContaining({ description: "2 servers · 1 done" }),
		);
	});

	it("confirms a finished pull and forgets it", () => {
		renderHost();
		jobs(job("s1"));
		jobs(job("s1", { phase: "done" }));

		expect(mocks.toast.success).toHaveBeenCalledWith(
			"Pulled nginx:1",
			expect.objectContaining({ description: "TakeFlow PROD" }),
		);
		expect(usePullStore.getState().jobs).toEqual({});
	});

	it("leaves a result the dialog is showing to the dialog", () => {
		renderHost();
		act(() => usePullStore.getState().open({ ref: "nginx:1", serverIDs: ["s1"] }));
		jobs(job("s1", { phase: "failed", error: "boom" }));

		expect(mocks.toast.error).not.toHaveBeenCalled();
		expect(mocks.toast).not.toHaveBeenCalled();
		expect(usePullStore.getState().jobs[pullKey("s1", "nginx:1")]?.announced).toBe(true);
	});

	it("drops the toast of a cancelled pull", () => {
		renderHost();
		jobs(job("s1"));
		jobs();

		expect(mocks.toast.dismiss).toHaveBeenCalledWith("pull:nginx:1");
	});
});

const server = { id: "s1", name: "TakeFlow PROD" };
const GB = 1024 ** 3;

function cleanup(extra: Partial<CleanupRun> = {}): CleanupRun {
	return {
		id: "s1",
		kind: "cleanup",
		finished: true,
		announced: false,
		steps: [
			{ kind: "images", server, all: true, reclaimed: 9.8 * GB, state: "done", error: "" },
			{
				kind: "volume",
				server,
				volume: { id: "v1", name: "old_data" },
				state: "failed",
				error: "volume is in use",
			},
		],
		...extra,
	};
}

const runs = (run: CleanupRun) => {
	act(() => useCleanupStore.setState({ runs: { [run.id]: run } }));
};

describe("ResourceJobsHost cleanups", () => {
	beforeEach(() => {
		useCleanupStore.getState().reset();
		usePullStore.getState().reset();
		vi.clearAllMocks();
	});

	it("shows the dialog the store asks for", () => {
		renderHost();
		act(() => useCleanupStore.setState({ view: { type: "review", serverID: "s1" } }));
		expect(screen.getByText("review s1")).toBeInTheDocument();

		act(() => useCleanupStore.setState({ view: { type: "run", runID: "fleet" } }));
		expect(screen.getByText("run fleet")).toBeInTheDocument();
	});

	it("announces a finished cleanup once with a way to the details", () => {
		const invalidate = renderHost();
		runs(cleanup({ finished: false }));
		expect(mocks.toast).not.toHaveBeenCalled();

		runs(cleanup());
		act(() => useCleanupStore.setState({ view: null }));

		expect(mocks.toast.success).toHaveBeenCalledTimes(1);
		expect(mocks.toast.success).toHaveBeenCalledWith(
			"Cleanup finished",
			expect.objectContaining({
				description: "Freed 9.8 GB · 1 volume kept",
				duration: Number.POSITIVE_INFINITY,
				closeButton: true,
			}),
		);
		const options = mocks.toast.success.mock.lastCall?.[1] as {
			action: { label: string; onClick: () => void };
		};
		expect(options.action.label).toBe("Details");
		act(() => options.action.onClick());
		expect(useCleanupStore.getState().view).toEqual({ type: "run", runID: "s1" });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["images-list"] });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: ["collection", "volumes"] });
	});

	it("announces a bulk removal across servers", () => {
		renderHost();
		runs(
			cleanup({
				id: "remove",
				kind: "remove",
				steps: [
					{
						kind: "image",
						server,
						image: { id: "i1", name: "api:1", size: GB },
						reclaimed: GB,
						state: "done",
						error: "",
					},
					{
						kind: "image",
						server: { id: "s2", name: "TakeFlow DEV" },
						image: { id: "i2", name: "api:2", size: GB },
						reclaimed: 0,
						state: "failed",
						error: "image is in use",
					},
				],
			}),
		);

		expect(mocks.toast.error).toHaveBeenCalledWith(
			"Removal finished with problems",
			expect.objectContaining({
				description: "2 servers · freed 1.0 GB · 1 failed",
				duration: Number.POSITIVE_INFINITY,
			}),
		);
	});

	it("offers to retry a failed prune", () => {
		const retry = vi.fn();
		useCleanupStore.setState({ retry });
		renderHost();
		runs(
			cleanup({
				kind: "prune",
				steps: [
					{
						kind: "images",
						server,
						all: false,
						reclaimed: 0,
						state: "failed",
						error: "Another prune is already running",
					},
				],
			}),
		);

		expect(mocks.toast.error).toHaveBeenCalledWith(
			"Prune failed",
			expect.objectContaining({
				description: "TakeFlow PROD · Another prune is already running",
				duration: Number.POSITIVE_INFINITY,
			}),
		);
		const options = mocks.toast.error.mock.lastCall?.[1] as {
			action: { label: string; onClick: () => void };
		};
		expect(options.action.label).toBe("Retry");
		const page = document.body.appendChild(document.createElement("button"));
		page.focus();
		act(() => options.action.onClick());
		expect(retry).toHaveBeenCalledWith("s1", "images");
		expect(page).not.toHaveFocus();
		page.remove();
	});

	it("takes an old result down when the run starts again and never reuses its id", () => {
		renderHost();
		const failed = cleanup({
			kind: "prune",
			steps: [{ kind: "images", server, all: false, reclaimed: 0, state: "failed", error: "boom" }],
		});
		runs(failed);
		const first = (mocks.toast.error.mock.lastCall?.[1] as { id: string }).id;

		runs({ ...failed, finished: false });
		expect(mocks.toast.dismiss).toHaveBeenCalledWith(first);

		runs(failed);
		const second = (mocks.toast.error.mock.lastCall?.[1] as { id: string }).id;
		expect(second).not.toBe(first);

		act(() => useCleanupStore.setState({ runs: {} }));
		expect(mocks.toast.dismiss).toHaveBeenCalledWith(second);
	});

	it("leaves a failed result up when the app shell goes away and still takes it down later", () => {
		const view = renderHostView();
		const failed = cleanup({
			kind: "prune",
			steps: [{ kind: "images", server, all: false, reclaimed: 0, state: "failed", error: "boom" }],
		});
		runs(failed);
		const id = (mocks.toast.error.mock.lastCall?.[1] as { id: string }).id;

		view.unmount();
		expect(mocks.toast.dismiss).not.toHaveBeenCalledWith(id);

		renderHostView();
		act(() => useCleanupStore.setState({ runs: {} }));
		expect(mocks.toast.dismiss).toHaveBeenCalledWith(id);
	});

	function renderRouted() {
		function Probe() {
			return (
				<>
					<Link to="/docs">Open the docs</Link>
					<output>{useLocation().pathname}</output>
				</>
			);
		}
		render(
			<QueryClientProvider client={new QueryClient()}>
				<MemoryRouter initialEntries={["/servers/s1"]}>
					<Probe />
					<Routes>
						<Route path="/docs" element={<p>API docs</p>} />
						<Route path="*" element={<ResourceJobsHost />} />
					</Routes>
				</MemoryRouter>
			</QueryClientProvider>,
		);
		return () => fireEvent.click(screen.getByRole("link", { name: "Open the docs" }));
	}

	const toastAction = () =>
		(mocks.toast.error.mock.lastCall?.[1] as { action: { label: string; onClick: () => void } })
			.action;

	const failedPrune = (extra: ("done" | "failed")[] = []) =>
		cleanup({
			kind: "prune",
			steps: (["failed", ...extra] as const).map((state) => ({
				kind: "images" as const,
				server,
				all: false,
				reclaimed: 0,
				state,
				error: state === "failed" ? "boom" : "",
			})),
		});

	it.each([
		["/docs", "/"],
		["/servers/s1", "/servers/s1"],
	])("shows what a toast action does when used on %s", async (from, lands) => {
		const retry = vi.fn();
		useCleanupStore.setState({ retry });
		const openDocs = renderRouted();
		runs(failedPrune());
		const action = toastAction();
		if (from === "/docs") openDocs();

		act(() => action.onClick());

		expect(screen.getByRole("status")).toHaveTextContent(new RegExp(`^${lands}$`));
		expect(retry).toHaveBeenCalledWith("s1", "images");
	});

	it("brings the details of a run back into the app", () => {
		const openDocs = renderRouted();
		const run = failedPrune(["done"]);
		runs(run);
		const action = toastAction();
		expect(action.label).toBe("Details");
		openDocs();

		act(() => action.onClick());

		expect(screen.getByRole("status")).toHaveTextContent(/^\/$/);
		expect(screen.getByText(`run ${run.id}`)).toBeInTheDocument();
	});

	it("brings a failed pull back into the app", () => {
		const openDocs = renderRouted();
		jobs(job("s1", { phase: "failed", error: "boom" }));
		const action = toastAction();
		expect(action.label).toBe("View");
		openDocs();

		act(() => action.onClick());

		expect(screen.getByRole("status")).toHaveTextContent(/^\/$/);
		expect(usePullStore.getState().view?.ref).toBe("nginx:1");
	});

	it("names what was cancelled in a bulk removal", () => {
		renderHost();
		const image = (id: string, state: "done" | "cancelled") => ({
			kind: "image" as const,
			server,
			image: { id, name: id, size: GB },
			reclaimed: state === "done" ? GB : 0,
			state,
			error: "",
		});
		runs(
			cleanup({
				id: "remove",
				kind: "remove",
				steps: [image("i1", "done"), image("i2", "cancelled")],
			}),
		);

		expect(mocks.toast.success).toHaveBeenCalledWith(
			"Images removed",
			expect.objectContaining({ description: "TakeFlow PROD · freed 1.0 GB · 1 cancelled" }),
		);

		runs(cleanup({ id: "remove", kind: "remove", steps: [image("i3", "cancelled")] }));
		expect(mocks.toast.success).toHaveBeenCalledWith(
			"Removal cancelled",
			expect.objectContaining({ description: "TakeFlow PROD · freed 0 B · 1 cancelled" }),
		);
	});

	it("stays quiet about a result the dialog is showing", () => {
		renderHost();
		act(() => useCleanupStore.setState({ view: { type: "run", runID: "s1" } }));
		runs(cleanup());

		expect(mocks.toast).not.toHaveBeenCalled();
		expect(useCleanupStore.getState().runs.s1?.announced).toBe(true);
	});
});
