import { create } from "zustand";
import { getAccessToken } from "@/lib/api";

export type PullPhase = "queued" | "pulling" | "done" | "failed";
export type LayerState = "done" | "downloading" | "waiting";

export interface PullLayer {
	id: string;
	status: string;
	current: number;
	total: number;
}

export interface PullJob {
	serverID: string;
	ref: string;
	phase: PullPhase;
	layers: PullLayer[];
	error: string;
	startedAt: number;
	endedAt: number | null;
	announced: boolean;
}

export interface PullView {
	ref: string;
	serverIDs: string[];
	fleet?: boolean;
	selected?: string[];
}

interface PullEvent {
	id?: string;
	status?: string;
	current?: number;
	total?: number;
	done?: boolean;
	error?: string;
}

interface PullStore {
	jobs: Record<string, PullJob>;
	view: PullView | null;
	open: (view: PullView) => void;
	close: () => void;
	start: (serverIDs: string[], ref: string) => void;
	cancel: (ref: string, serverIDs: string[]) => void;
	forget: (ref: string) => void;
	markAnnounced: (ref: string) => void;
	reset: () => void;
}

const LAYER_STATUSES = new Set([
	"Already exists",
	"Download complete",
	"Downloading",
	"Extracting",
	"Pull complete",
	"Pulling fs layer",
	"Verifying Checksum",
	"Waiting",
]);

const FINISHED_LAYERS = new Set(["Already exists", "Pull complete"]);

type QueuedPull = { serverID: string; controller: AbortController };

const controllers = new Map<string, AbortController>();
const queues = new Map<string, QueuedPull[]>();

export function pullKey(serverID: string, ref: string): string {
	return `${serverID}\n${ref}`;
}

export function isPullActive(job: Pick<PullJob, "phase">): boolean {
	return job.phase === "queued" || job.phase === "pulling";
}

export function layerState(layer: PullLayer): LayerState {
	if (FINISHED_LAYERS.has(layer.status)) return "done";
	return layer.current > 0 ? "downloading" : "waiting";
}

export function pullBytes(job: PullJob): { current: number; total: number } {
	return job.layers.reduce(
		(sum, layer) => ({
			current: sum.current + layer.current,
			total: sum.total + layer.total,
		}),
		{ current: 0, total: 0 },
	);
}

export function pullPercent(job: PullJob): number {
	if (job.phase === "done") return 100;
	const { current, total } = pullBytes(job);
	return total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
}

function withLayer(layers: PullLayer[], event: PullEvent): PullLayer[] {
	const id = event.id ?? "";
	const status = event.status ?? "";
	if (!id || !LAYER_STATUSES.has(status)) return layers;
	const index = layers.findIndex((layer) => layer.id === id);
	const previous = layers[index];
	const total = event.total || previous?.total || 0;
	const complete = status === "Download complete" || FINISHED_LAYERS.has(status);
	const next: PullLayer = {
		id,
		status,
		total,
		current: complete ? total : (event.current ?? previous?.current ?? 0),
	};
	if (!previous) return [...layers, next];
	return layers.map((layer, position) => (position === index ? next : layer));
}

async function readEvents(
	body: ReadableStream<Uint8Array>,
	handle: (type: string, data: string) => boolean,
): Promise<boolean> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let type = "";
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return false;
		buffer += decoder.decode(value, { stream: true });
		const lines = buffer.split("\n");
		buffer = lines.pop() ?? "";
		for (const line of lines) {
			if (line.startsWith("event: ")) {
				type = line.slice(7);
			} else if (line.startsWith("data: ")) {
				if (handle(type, line.slice(6))) return true;
				type = "";
			}
		}
	}
}

function parseEvent(data: string): PullEvent {
	try {
		return JSON.parse(data) as PullEvent;
	} catch {
		return {};
	}
}

export const usePullStore = create<PullStore>()((set, get) => {
	function patch(key: string, change: (job: PullJob) => Partial<PullJob>) {
		set((state) => {
			const job = state.jobs[key];
			if (!job) return state;
			return { jobs: { ...state.jobs, [key]: { ...job, ...change(job) } } };
		});
	}

	async function run(serverID: string, ref: string, controller: AbortController) {
		const key = pullKey(serverID, ref);
		const apply = (change: (job: PullJob) => Partial<PullJob>) => {
			if (!controller.signal.aborted) patch(key, change);
		};
		const finish = (error: string) => {
			apply(() => ({ phase: error ? "failed" : "done", error, endedAt: Date.now() }));
		};

		try {
			const token = getAccessToken();
			const params = new URLSearchParams({ server_id: serverID, image: ref });
			const res = await fetch(`/api/dk/images/pull?${params.toString()}`, {
				headers: token ? { Authorization: token } : {},
				signal: controller.signal,
			});
			if (!res.ok || !res.body) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				finish(body.error || "Pull failed");
				return;
			}
			const settled = await readEvents(res.body, (type, data) => {
				const event = parseEvent(data);
				if (type === "done") {
					finish("");
					return true;
				}
				if (type === "error") {
					finish(event.error || "Pull failed");
					return true;
				}
				if (type !== "progress") return false;
				apply((job) => ({ layers: withLayer(job.layers, event) }));
				if (!event.done) return false;
				finish(event.error ?? "");
				return true;
			});
			if (!settled) finish("Connection lost before the pull finished");
		} catch (error) {
			finish(error instanceof Error ? error.message : "Pull failed");
		}
	}

	async function drain(ref: string, queue: QueuedPull[]) {
		for (let next = queue.shift(); next; next = queue.shift()) {
			const { serverID, controller } = next;
			if (controller.signal.aborted) continue;
			patch(pullKey(serverID, ref), () => ({ phase: "pulling", startedAt: Date.now() }));
			await run(serverID, ref, controller);
		}
		if (queues.get(ref) === queue) queues.delete(ref);
	}

	function enqueue(ref: string, batch: QueuedPull[]) {
		const running = queues.get(ref);
		if (running) {
			running.push(...batch);
			return;
		}
		queues.set(ref, batch);
		void drain(ref, batch);
	}

	function drop(match: (job: PullJob) => boolean) {
		set((state) => ({
			jobs: Object.fromEntries(Object.entries(state.jobs).filter(([, job]) => !match(job))),
		}));
	}

	return {
		jobs: {},
		view: null,
		open: (view) => set({ view }),
		close: () => set({ view: null }),
		start: (serverIDs, ref) => {
			const batch: QueuedPull[] = [];
			for (const serverID of serverIDs) {
				const key = pullKey(serverID, ref);
				const current = get().jobs[key];
				if (current && isPullActive(current)) continue;
				const controller = new AbortController();
				controllers.set(key, controller);
				set((state) => ({
					jobs: {
						...state.jobs,
						[key]: {
							serverID,
							ref,
							phase: "queued",
							layers: [],
							error: "",
							startedAt: Date.now(),
							endedAt: null,
							announced: false,
						},
					},
				}));
				batch.push({ serverID, controller });
			}
			enqueue(ref, batch);
		},
		cancel: (ref, serverIDs) => {
			const targeted = (job: PullJob) =>
				job.ref === ref && isPullActive(job) && serverIDs.includes(job.serverID);
			for (const job of Object.values(get().jobs)) {
				if (targeted(job)) controllers.get(pullKey(job.serverID, ref))?.abort();
			}
			drop(targeted);
			if (!Object.values(get().jobs).some((job) => job.ref === ref && isPullActive(job))) {
				queues.delete(ref);
			}
		},
		forget: (ref) => drop((job) => job.ref === ref && !isPullActive(job)),
		markAnnounced: (ref) => {
			for (const job of Object.values(get().jobs)) {
				if (job.ref === ref && !isPullActive(job)) {
					patch(pullKey(job.serverID, ref), () => ({ announced: true }));
				}
			}
		},
		reset: () => {
			for (const controller of controllers.values()) controller.abort();
			controllers.clear();
			queues.clear();
			set({ jobs: {}, view: null });
		},
	};
});
