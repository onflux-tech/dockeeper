import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	layerState,
	pullBytes,
	pullKey,
	pullPercent,
	usePullStore,
	type PullJob,
} from "../pull-store";

function controlledStream() {
	let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
	const body = new ReadableStream<Uint8Array>({
		start(value) {
			controller = value;
		},
	});
	const write = (text: string) => controller?.enqueue(new TextEncoder().encode(text));
	return {
		body,
		write,
		send: (event: string, data: unknown) =>
			write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
		end: () => controller?.close(),
	};
}

function stubStreams() {
	const streams: ReturnType<typeof controlledStream>[] = [];
	const signals: AbortSignal[] = [];
	const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
		const stream = controlledStream();
		streams.push(stream);
		signals.push(init?.signal as AbortSignal);
		return Promise.resolve({ ok: true, body: stream.body } as Response);
	});
	vi.stubGlobal("fetch", fetchMock);
	return { fetchMock, streams, signals };
}

const job = (serverID = "s1", ref = "nginx:1"): PullJob | undefined =>
	usePullStore.getState().jobs[pullKey(serverID, ref)];

describe("pull store", () => {
	beforeEach(() => usePullStore.getState().reset());
	afterEach(() => vi.unstubAllGlobals());

	it("keeps pulling after the dialog closes and records layer progress", async () => {
		const { fetchMock, streams } = stubStreams();
		usePullStore.getState().open({ ref: "", serverIDs: ["s1"] });
		usePullStore.getState().start(["s1"], "nginx:1");
		usePullStore.getState().close();

		await vi.waitFor(() => expect(streams).toHaveLength(1));
		expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
			"/api/dk/images/pull?server_id=s1&image=nginx%3A1",
		);
		expect(job()?.phase).toBe("pulling");

		streams[0]?.send("progress", { id: "1", status: "Pulling from library/nginx" });
		streams[0]?.send("progress", { id: "aaa", status: "Downloading", current: 25, total: 100 });
		streams[0]?.write("event: progress\n");
		streams[0]?.write('data: {"id":"bbb","status":"Waiting"}\n\n');

		await vi.waitFor(() => expect(job()?.layers.map((l) => l.id)).toEqual(["aaa", "bbb"]));
		expect(pullPercent(job() as PullJob)).toBe(25);
		expect(pullBytes(job() as PullJob)).toEqual({ current: 25, total: 100 });

		streams[0]?.send("progress", { id: "aaa", status: "Pull complete" });
		await vi.waitFor(() => expect(layerState(job()?.layers[0] as never)).toBe("done"));
		expect(pullBytes(job() as PullJob)).toEqual({ current: 100, total: 100 });
		expect(layerState(job()?.layers[1] as never)).toBe("waiting");

		streams[0]?.send("done", {});
		await vi.waitFor(() => expect(job()?.phase).toBe("done"));
		expect(job()?.endedAt).not.toBeNull();
		expect(pullPercent(job() as PullJob)).toBe(100);
	});

	it("pulls a fleet one server at a time", async () => {
		const { fetchMock, streams } = stubStreams();
		usePullStore.getState().start(["s1", "s2", "s3"], "nginx:1");

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect([job("s1")?.phase, job("s2")?.phase, job("s3")?.phase]).toEqual([
			"pulling",
			"queued",
			"queued",
		]);

		await vi.waitFor(() => expect(streams).toHaveLength(1));
		streams[0]?.send("error", { error: "boom" });
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		expect([job("s1")?.phase, job("s2")?.phase]).toEqual(["failed", "pulling"]);

		usePullStore.getState().cancel("nginx:1", ["s1", "s2", "s3"]);

		expect(job("s2")).toBeUndefined();
		expect(job("s3")).toBeUndefined();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("runs one request per server and reference, one at a time", async () => {
		const { fetchMock, streams } = stubStreams();
		usePullStore.getState().start(["s1"], "nginx:1");
		usePullStore.getState().start(["s1", "s2"], "nginx:1");

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(job("s2")?.phase).toBe("queued");

		await vi.waitFor(() => expect(streams).toHaveLength(1));
		streams[0]?.send("done", {});
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		expect(job("s2")?.phase).toBe("pulling");

		usePullStore.getState().start(["s1"], "nginx:1");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(job()?.phase).toBe("queued");
	});

	it("queues a retry behind the server still pulling", async () => {
		const { fetchMock, streams } = stubStreams();
		usePullStore.getState().start(["s1", "s2"], "nginx:1");
		await vi.waitFor(() => expect(streams).toHaveLength(1));
		streams[0]?.send("error", { error: "boom" });
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

		usePullStore.getState().start(["s1"], "nginx:1");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(job("s1")?.phase).toBe("queued");

		await vi.waitFor(() => expect(streams).toHaveLength(2));
		streams[1]?.send("done", {});
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
		expect(job("s1")?.phase).toBe("pulling");
	});

	it("starts a new request once the queue of a reference has drained", async () => {
		const { fetchMock, streams } = stubStreams();
		usePullStore.getState().start(["s1"], "nginx:1");
		await vi.waitFor(() => expect(streams).toHaveLength(1));
		streams[0]?.send("error", { error: "boom" });
		await vi.waitFor(() => expect(job()?.phase).toBe("failed"));
		await new Promise((resolve) => setTimeout(resolve, 0));

		usePullStore.getState().start(["s1"], "nginx:1");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(job()?.phase).toBe("pulling");
	});

	it("cancels a queued server without touching the others", async () => {
		const { fetchMock, streams, signals } = stubStreams();
		usePullStore.getState().start(["s1", "s2"], "nginx:1");
		usePullStore.getState().start(["s3"], "nginx:1");
		await vi.waitFor(() => expect(streams).toHaveLength(1));

		usePullStore.getState().cancel("nginx:1", ["s3"]);

		expect(job("s3")).toBeUndefined();
		expect([job("s1")?.phase, job("s2")?.phase]).toEqual(["pulling", "queued"]);
		expect(signals[0]?.aborted).toBe(false);
		streams[0]?.send("done", {});
		await vi.waitFor(() => expect(streams).toHaveLength(2));
		streams[1]?.send("done", {});
		await vi.waitFor(() => expect(job("s2")?.phase).toBe("done"));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("moves on to the next server when the one pulling is cancelled", async () => {
		const { fetchMock, streams, signals } = stubStreams();
		usePullStore.getState().start(["s1", "s2"], "nginx:1");
		await vi.waitFor(() => expect(streams).toHaveLength(1));

		usePullStore.getState().cancel("nginx:1", ["s1"]);

		expect(signals[0]?.aborted).toBe(true);
		expect(job("s1")).toBeUndefined();
		expect(fetchMock).toHaveBeenCalledTimes(1);
		streams[0]?.end();
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		expect(job("s2")?.phase).toBe("pulling");
	});

	it("keeps one request at a time after a partial cancel", () => {
		const { fetchMock } = stubStreams();
		usePullStore.getState().start(["s1", "s2"], "nginx:1");
		usePullStore.getState().cancel("nginx:1", ["s2"]);

		usePullStore.getState().start(["s2"], "nginx:1");

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(job("s2")?.phase).toBe("queued");
	});

	it("starts again right away after a cancel", () => {
		const { fetchMock } = stubStreams();
		usePullStore.getState().start(["s1"], "nginx:1");
		usePullStore.getState().cancel("nginx:1", ["s1"]);

		usePullStore.getState().start(["s2"], "nginx:1");

		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(job("s2")?.phase).toBe("pulling");
	});

	it("aborts the request on cancel and drops only the unfinished jobs", async () => {
		const { streams, signals } = stubStreams();
		usePullStore.getState().start(["s2", "s1"], "nginx:1");
		await vi.waitFor(() => expect(streams).toHaveLength(1));
		streams[0]?.send("done", {});
		await vi.waitFor(() => expect(streams).toHaveLength(2));

		usePullStore.getState().cancel("nginx:1", ["s2", "s1"]);
		streams[1]?.send("progress", { id: "aaa", status: "Downloading", current: 1, total: 2 });

		expect(signals[1]?.aborted).toBe(true);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(job("s1")).toBeUndefined();
		expect(job("s2")?.phase).toBe("done");
	});

	it("keeps the message of a failed pull", async () => {
		const { streams } = stubStreams();
		usePullStore.getState().start(["s1"], "nginx:1");
		await vi.waitFor(() => expect(streams).toHaveLength(1));
		streams[0]?.send("progress", { status: "", done: true, error: "no space left on device" });

		await vi.waitFor(() => expect(job()?.phase).toBe("failed"));
		expect(job()?.error).toBe("no space left on device");

		usePullStore.getState().start(["s1"], "other:1");
		await vi.waitFor(() => expect(streams).toHaveLength(2));
		streams[1]?.send("error", { error: "data stream channel closed" });
		await vi.waitFor(() => expect(job("s1", "other:1")?.error).toBe("data stream channel closed"));

		usePullStore.getState().start(["s1"], "cut:1");
		await vi.waitFor(() => expect(streams).toHaveLength(3));
		streams[2]?.end();
		await vi.waitFor(() => expect(job("s1", "cut:1")?.phase).toBe("failed"));
		expect(job("s1", "cut:1")?.error).toBe("Connection lost before the pull finished");
	});

	it("reports a refused request", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValue({
				ok: false,
				statusText: "Bad Gateway",
				json: async () => ({ error: "server is not connected" }),
			}),
		);
		usePullStore.getState().start(["s1"], "nginx:1");

		await vi.waitFor(() => expect(job()?.error).toBe("server is not connected"));
	});

	it("aborts everything and forgets the jobs on reset", async () => {
		const { streams, signals } = stubStreams();
		usePullStore.getState().open({ ref: "nginx:1", serverIDs: ["s1"] });
		usePullStore.getState().start(["s1"], "nginx:1");
		await vi.waitFor(() => expect(streams).toHaveLength(1));

		usePullStore.getState().reset();

		expect(signals[0]?.aborted).toBe(true);
		expect(usePullStore.getState().jobs).toEqual({});
		expect(usePullStore.getState().view).toBeNull();
	});
});
