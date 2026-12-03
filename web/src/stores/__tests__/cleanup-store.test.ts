import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { freedBytes, useCleanupStore, type CleanupRun } from "../cleanup-store";

vi.mock("sonner", () => ({ toast: { info: vi.fn() } }));

interface Call {
	url: string;
	method: string;
	body: unknown;
	signal: AbortSignal;
	reply: (status: number, body: unknown) => void;
}

function stubRequests() {
	const calls: Call[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(
			(url: string, init: RequestInit) =>
				new Promise<Response>((resolve) => {
					calls.push({
						url,
						method: init.method ?? "GET",
						body: init.body ? JSON.parse(String(init.body)) : undefined,
						signal: init.signal as AbortSignal,
						reply: (status, body) =>
							resolve({
								ok: status < 400,
								statusText: "error",
								json: async () => body,
							} as Response),
					});
				}),
		),
	);
	return calls;
}

const run = (id = "s1"): CleanupRun | undefined => useCleanupStore.getState().runs[id];

const states = (id = "s1") => run(id)?.steps.map((step) => step.state);

function startReview() {
	useCleanupStore.getState().startCleanup(
		{ id: "s1", name: "TakeFlow PROD" },
		{
			images: "all",
			volumes: [
				{ id: "v1", name: "old_data" },
				{ id: "v2", name: "minio_data" },
			],
		},
	);
}

describe("cleanup store", () => {
	beforeEach(() => useCleanupStore.getState().reset());
	afterEach(() => vi.unstubAllGlobals());

	it("prunes images first, removes volumes one at a time and keeps going after a refusal", async () => {
		const calls = stubRequests();
		startReview();

		expect(states()).toEqual(["running", "pending", "pending"]);
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]).toMatchObject({
			url: "/api/dk/images/prune",
			method: "POST",
			body: { server_id: "s1", all: true },
		});

		calls[0]?.reply(200, { success: true, space_reclaimed: 4096 });
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		expect(calls[1]).toMatchObject({
			url: "/api/dk/volumes/v1",
			method: "DELETE",
			body: { force: false, cascade_options: { keep_backup_records: true } },
		});

		calls[1]?.reply(502, { error: "volume is in use" });
		await vi.waitFor(() => expect(calls).toHaveLength(3));
		calls[2]?.reply(200, { success: true });

		await vi.waitFor(() => expect(run()?.finished).toBe(true));
		expect(states()).toEqual(["done", "failed", "done"]);
		expect(run()?.steps[1]?.error).toBe("volume is in use");
		expect(freedBytes(run() as CleanupRun)).toBe(4096);
	});

	it("removes images one at a time and counts what was freed", async () => {
		const calls = stubRequests();
		useCleanupStore.getState().startRemove([
			{ server: { id: "s1", name: "PROD" }, image: { id: "i1", name: "api:1", size: 10 } },
			{ server: { id: "s2", name: "DEV" }, image: { id: "i2", name: "api:2", size: 20 } },
		]);

		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]?.url).toBe("/api/dk/images/i1?force=true");
		expect(calls[0]?.method).toBe("DELETE");
		calls[0]?.reply(409, { error: "image is in use" });
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		calls[1]?.reply(200, {});

		await vi.waitFor(() => expect(run("remove")?.finished).toBe(true));
		expect(states("remove")).toEqual(["failed", "done"]);
		expect(run("remove")?.kind).toBe("remove");
		expect(freedBytes(run("remove") as CleanupRun)).toBe(20);
	});

	it("retries only the prune when asked, leaving refused volumes alone", async () => {
		const calls = stubRequests();
		startReview();
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		calls[0]?.reply(502, { error: "docker is busy" });
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		calls[1]?.reply(502, { error: "volume is in use" });
		await vi.waitFor(() => expect(calls).toHaveLength(3));
		calls[2]?.reply(200, { success: true });
		await vi.waitFor(() => expect(run()?.finished).toBe(true));

		useCleanupStore.getState().retry("s1", "images");
		await vi.waitFor(() => expect(calls).toHaveLength(4));
		calls[3]?.reply(200, { success: true, space_reclaimed: 1 });
		await vi.waitFor(() => expect(run()?.finished).toBe(true));

		expect(calls).toHaveLength(4);
		expect(calls[3]?.url).toBe("/api/dk/images/prune");
		expect(states()).toEqual(["done", "failed", "done"]);
		expect(run()?.steps[1]?.error).toBe("volume is in use");
	});

	it("refuses a second prune on a server a fleet run is still working on", async () => {
		const calls = stubRequests();
		const store = useCleanupStore.getState();
		const fleet = [
			{ id: "s1", name: "TakeFlow PROD" },
			{ id: "s2", name: "TakeFlow DEV" },
		];
		expect(store.startPrune(fleet, true)).toBe(true);

		expect(store.startPrune([{ id: "s2", name: "TakeFlow DEV" }], false)).toBe(false);
		store.openReview("s1");

		expect(run("s2")).toBeUndefined();
		expect(useCleanupStore.getState().view).toEqual({ type: "run", runID: "fleet" });
		await vi.waitFor(() => expect(calls).toHaveLength(1));
	});

	it("says a second bulk removal was not started", async () => {
		stubRequests();
		const store = useCleanupStore.getState();
		const item = (id: string) => ({
			server: { id: "s1", name: "TakeFlow PROD" },
			image: { id, name: id, size: 1 },
		});
		expect(store.startRemove([item("i1")])).toBe(true);

		expect(store.startRemove([item("i2")])).toBe(false);
		expect(run("remove")?.steps).toHaveLength(1);
		expect(toast.info).toHaveBeenCalledWith("Another run is still in progress", {
			description: "Your request wasn't started. Try again when it finishes.",
		});
	});

	it("skips the queued removals when asked and retries only what failed", async () => {
		const calls = stubRequests();
		const item = (id: string) => ({
			server: { id: "s1", name: "TakeFlow PROD" },
			image: { id, name: id, size: 1 },
		});
		useCleanupStore.getState().startRemove([item("i1"), item("i2"), item("i3")]);
		await vi.waitFor(() => expect(calls).toHaveLength(1));

		useCleanupStore.getState().cancelRemaining("remove");
		calls[0]?.reply(502, { error: "conflict" });
		await vi.waitFor(() => expect(run("remove")?.finished).toBe(true));

		expect(states("remove")).toEqual(["failed", "cancelled", "cancelled"]);
		useCleanupStore.getState().retry("remove");
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		expect(states("remove")).toEqual(["running", "cancelled", "cancelled"]);
	});

	it("refuses a prune while a bulk removal is still changing that server", async () => {
		const calls = stubRequests();
		const server = { id: "s1", name: "TakeFlow PROD" };
		useCleanupStore
			.getState()
			.startRemove([{ server, image: { id: "i1", name: "api:1", size: 1 } }]);
		await vi.waitFor(() => expect(calls).toHaveLength(1));

		expect(useCleanupStore.getState().startPrune([server], false)).toBe(false);
		expect(calls).toHaveLength(1);
		expect(useCleanupStore.getState().view).toEqual({ type: "run", runID: "remove" });
	});

	it("keeps one run per server and shows it instead of a new review", async () => {
		const calls = stubRequests();
		startReview();
		useCleanupStore.getState().close();

		startReview();
		useCleanupStore.getState().openReview("s1");

		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(useCleanupStore.getState().view).toEqual({ type: "run", runID: "s1" });
		expect(states()).toEqual(["running", "pending", "pending"]);
	});

	it("offers a new review once the previous run finished", async () => {
		const calls = stubRequests();
		useCleanupStore.getState().startPrune([{ id: "s1", name: "TakeFlow PROD" }], false);
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		calls[0]?.reply(200, { success: true, space_reclaimed: 1 });
		await vi.waitFor(() => expect(run()?.finished).toBe(true));

		useCleanupStore.getState().openReview("s1");

		expect(useCleanupStore.getState().view).toEqual({ type: "review", serverID: "s1" });
		expect(run()).toBeUndefined();
	});

	it("prunes several servers in turn and retries only the failed ones", async () => {
		const calls = stubRequests();
		useCleanupStore.getState().startPrune(
			[
				{ id: "s1", name: "TakeFlow PROD" },
				{ id: "s2", name: "TakeFlow DEV" },
			],
			false,
		);
		await vi.waitFor(() => expect(calls).toHaveLength(1));
		calls[0]?.reply(502, { error: "Another prune is already running" });
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		expect(calls[1]?.body).toEqual({ server_id: "s2", all: false });
		calls[1]?.reply(200, { success: true, space_reclaimed: 10 });

		await vi.waitFor(() => expect(run("fleet")?.finished).toBe(true));
		expect(states("fleet")).toEqual(["failed", "done"]);

		useCleanupStore.getState().retry("fleet");

		await vi.waitFor(() => expect(calls).toHaveLength(3));
		expect(calls[2]?.body).toEqual({ server_id: "s1", all: false });
		calls[2]?.reply(200, { success: true, space_reclaimed: 5 });
		await vi.waitFor(() => expect(run("fleet")?.finished).toBe(true));
		expect(states("fleet")).toEqual(["done", "done"]);
		expect(freedBytes(run("fleet") as CleanupRun)).toBe(15);
	});

	it("does not let an aborted run drive the next one", async () => {
		const calls = stubRequests();
		startReview();
		await vi.waitFor(() => expect(calls).toHaveLength(1));

		useCleanupStore.getState().reset();
		startReview();
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		calls[0]?.reply(200, { success: true, space_reclaimed: 1 });
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(calls).toHaveLength(2);
		expect(states()).toEqual(["running", "pending", "pending"]);
	});

	it("stops issuing requests after reset", async () => {
		const calls = stubRequests();
		startReview();
		await vi.waitFor(() => expect(calls).toHaveLength(1));

		useCleanupStore.getState().reset();
		calls[0]?.reply(200, { success: true, space_reclaimed: 1 });
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(calls[0]?.signal.aborted).toBe(true);
		expect(calls).toHaveLength(1);
		expect(useCleanupStore.getState().runs).toEqual({});
	});
});
