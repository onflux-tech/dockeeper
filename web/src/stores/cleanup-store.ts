import { toast } from "sonner";
import { create } from "zustand";
import { dkRequest } from "@/lib/dk-request";

export type StepState = "pending" | "running" | "done" | "failed" | "cancelled";

export interface CleanupServer {
	id: string;
	name: string;
}

interface StepBase {
	server: CleanupServer;
	state: StepState;
	error: string;
}

export type CleanupStep =
	| (StepBase & { kind: "images"; all: boolean; reclaimed: number })
	| (StepBase & { kind: "image"; image: RemovalImage; reclaimed: number })
	| (StepBase & { kind: "volume"; volume: { id: string; name: string } });

export interface RemovalImage {
	id: string;
	name: string;
	size: number;
}

export interface CleanupRun {
	id: string;
	kind: "cleanup" | "prune" | "remove";
	steps: CleanupStep[];
	finished: boolean;
	announced: boolean;
}

export type CleanupView = { type: "review"; serverID: string } | { type: "run"; runID: string };

export interface CleanupSelection {
	images: "dangling" | "all" | null;
	volumes: { id: string; name: string }[];
}

interface CleanupStore {
	runs: Record<string, CleanupRun>;
	view: CleanupView | null;
	openReview: (serverID: string) => void;
	openRun: (runID: string) => void;
	close: () => void;
	startCleanup: (server: CleanupServer, selection: CleanupSelection) => boolean;
	startPrune: (servers: CleanupServer[], all: boolean) => boolean;
	startRemove: (images: { server: CleanupServer; image: RemovalImage }[]) => boolean;
	retry: (runID: string, only?: CleanupStep["kind"]) => void;
	cancelRemaining: (runID: string) => void;
	markAnnounced: (runID: string) => void;
	forget: (runID: string) => void;
	reset: () => void;
}

const controllers = new Map<string, AbortController>();

export function freedBytes(run: CleanupRun): number {
	return run.steps.reduce((sum, step) => sum + (step.kind === "volume" ? 0 : step.reclaimed), 0);
}

export function stepKey(step: CleanupStep): string {
	if (step.kind === "volume") return step.volume.id;
	return step.kind === "image" ? step.image.id : step.server.id;
}

export function isRunning(run: CleanupRun | undefined): boolean {
	return !!run && !run.finished;
}

function changesServer(step: CleanupStep): boolean {
	return step.state === "pending" || step.state === "running";
}

function busyRun(
	runs: Record<string, CleanupRun>,
	runID: string,
	servers: string[],
): CleanupRun | undefined {
	if (isRunning(runs[runID])) return runs[runID];
	return Object.values(runs).find(
		(run) =>
			isRunning(run) &&
			run.steps.some((step) => changesServer(step) && servers.includes(step.server.id)),
	);
}

function showBusy(run: CleanupRun): CleanupView {
	toast.info("Another run is still in progress", {
		description: "Your request wasn't started. Try again when it finishes.",
	});
	return { type: "run", runID: run.id };
}

function request(url: string, method: string, body: unknown, signal: AbortSignal) {
	return dkRequest<{ space_reclaimed?: number }>(url, { method, body, signal });
}

async function perform(step: CleanupStep, signal: AbortSignal): Promise<Partial<CleanupStep>> {
	if (step.kind === "images") {
		const data = await request(
			"/api/dk/images/prune",
			"POST",
			{ server_id: step.server.id, all: step.all },
			signal,
		);
		return { reclaimed: data.space_reclaimed ?? 0 };
	}
	if (step.kind === "image") {
		await request(`/api/dk/images/${step.image.id}?force=true`, "DELETE", undefined, signal);
		return { reclaimed: step.image.size };
	}
	await request(
		`/api/dk/volumes/${step.volume.id}`,
		"DELETE",
		{ force: false, cascade_options: { keep_backup_records: true } },
		signal,
	);
	return {};
}

export const useCleanupStore = create<CleanupStore>()((set, get) => {
	function patch(runID: string, change: (run: CleanupRun) => CleanupRun) {
		set((state) => {
			const run = state.runs[runID];
			return run ? { runs: { ...state.runs, [runID]: change(run) } } : state;
		});
	}

	function patchStep(runID: string, index: number, change: Partial<CleanupStep>) {
		patch(runID, (run) => ({
			...run,
			steps: run.steps.map((step, position) =>
				position === index ? ({ ...step, ...change } as CleanupStep) : step,
			),
		}));
	}

	async function execute(runID: string, controller: AbortController) {
		const count = get().runs[runID]?.steps.length ?? 0;
		for (let index = 0; index < count; index++) {
			if (controller.signal.aborted) return;
			const step = get().runs[runID]?.steps[index];
			if (!step || step.state !== "pending") continue;
			patchStep(runID, index, { state: "running", error: "" });
			try {
				const result = await perform(step, controller.signal);
				if (controller.signal.aborted) return;
				patchStep(runID, index, { ...result, state: "done" });
			} catch (error) {
				if (controller.signal.aborted) return;
				patchStep(runID, index, {
					state: "failed",
					error: error instanceof Error ? error.message : "Request failed",
				});
			}
		}
		patch(runID, (run) => ({ ...run, finished: true }));
	}

	function launch(run: CleanupRun) {
		const controller = new AbortController();
		controllers.set(run.id, controller);
		set((state) => ({
			runs: { ...state.runs, [run.id]: run },
			view: { type: "run", runID: run.id },
		}));
		void execute(run.id, controller);
	}

	function blocked(runID: string, steps: CleanupStep[]): boolean {
		const servers = steps.filter(changesServer).map((step) => step.server.id);
		const busy = busyRun(get().runs, runID, servers);
		if (busy) set({ view: showBusy(busy) });
		return !!busy;
	}

	function start(id: string, kind: CleanupRun["kind"], steps: CleanupStep[]): boolean {
		if (steps.length === 0 || blocked(id, steps)) return false;
		launch({ id, kind, steps, finished: false, announced: false });
		return true;
	}

	function forget(runID: string) {
		if (isRunning(get().runs[runID])) return;
		set((state) => ({
			runs: Object.fromEntries(Object.entries(state.runs).filter(([id]) => id !== runID)),
		}));
	}

	return {
		runs: {},
		view: null,
		openReview: (serverID) => {
			const busy = busyRun(get().runs, serverID, [serverID]);
			if (busy) {
				set({ view: { type: "run", runID: busy.id } });
				return;
			}
			forget(serverID);
			set({ view: { type: "review", serverID } });
		},
		openRun: (runID) => set({ view: { type: "run", runID } }),
		close: () => set({ view: null }),
		startCleanup: (server, selection) => {
			const images: CleanupStep[] = selection.images
				? [
						{
							kind: "images",
							server,
							all: selection.images === "all",
							reclaimed: 0,
							state: "pending",
							error: "",
						},
					]
				: [];
			const volumes: CleanupStep[] = selection.volumes.map((volume) => ({
				kind: "volume",
				server,
				volume,
				state: "pending",
				error: "",
			}));
			return start(server.id, "cleanup", [...images, ...volumes]);
		},
		startPrune: (servers, all) => {
			const [only] = servers;
			return start(
				servers.length === 1 && only ? only.id : "fleet",
				"prune",
				servers.map((server) => ({
					kind: "images",
					server,
					all,
					reclaimed: 0,
					state: "pending",
					error: "",
				})),
			);
		},
		startRemove: (images) => {
			return start(
				"remove",
				"remove",
				images.map(({ server, image }) => ({
					kind: "image",
					server,
					image,
					reclaimed: 0,
					state: "pending",
					error: "",
				})),
			);
		},
		retry: (runID, only) => {
			const run = get().runs[runID];
			if (!run || !run.finished) return;
			const steps = run.steps.map(
				(step): CleanupStep =>
					step.state !== "failed" || (only && step.kind !== only)
						? step
						: { ...step, state: "pending", error: "" },
			);
			if (blocked(runID, steps)) return;
			launch({ ...run, finished: false, announced: false, steps });
		},
		cancelRemaining: (runID) =>
			patch(runID, (run) => ({
				...run,
				steps: run.steps.map(
					(step): CleanupStep =>
						step.state === "pending" ? { ...step, state: "cancelled" } : step,
				),
			})),
		markAnnounced: (runID) => patch(runID, (run) => ({ ...run, announced: true })),
		forget,
		reset: () => {
			for (const controller of controllers.values()) controller.abort();
			controllers.clear();
			set({ runs: {}, view: null });
		},
	};
});
