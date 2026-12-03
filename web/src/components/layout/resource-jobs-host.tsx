import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { PullDialog } from "@/components/images/pull-dialog";
import {
	CleanupRunDialog,
	ReviewCleanupDialog,
} from "@/components/server/storage/review-cleanup-dialog";
import { useServers } from "@/hooks/use-servers";
import { formatBytes } from "@/lib/format";
import { leaveToast, STICKY } from "@/lib/toast";
import { freedBytes, useCleanupStore, type CleanupRun } from "@/stores/cleanup-store";
import {
	isPullActive,
	pullPercent,
	usePullStore,
	type PullJob,
	type PullView,
} from "@/stores/pull-store";

export function ResourceJobsHost() {
	const hasPulls = usePullStore((state) => Object.keys(state.jobs).length > 0);
	const view = useCleanupStore((state) => state.view);

	useEffect(() => {
		mountedHosts += 1;
		return () => {
			mountedHosts -= 1;
		};
	}, []);

	return (
		<>
			{hasPulls ? <PullToasts /> : null}
			<CleanupToasts />
			<PullDialog />
			{view?.type === "review" ? <ReviewCleanupDialog serverID={view.serverID} /> : null}
			{view?.type === "run" ? <CleanupRunDialog runID={view.runID} /> : null}
		</>
	);
}

let announcements = 0;
let mountedHosts = 0;

function useBackToApp() {
	const navigate = useNavigate();
	return useCallback(
		(act: () => void) => () =>
			leaveToast(() => {
				if (mountedHosts === 0) void navigate("/");
				act();
			}),
		[navigate],
	);
}
const pullResults = new Map<string, string>();
const cleanupResults = new Map<string, string>();

function announcementID(prefix: string): string {
	announcements += 1;
	return `${prefix}:${announcements}`;
}

function announce(run: CleanupRun, id: string, details: () => void, retry: () => void) {
	const failed = run.steps.filter((step) => step.state === "failed");
	const freed = formatBytes(freedBytes(run));
	const [first] = run.steps;

	if (run.kind === "cleanup") {
		const kept = failed.filter((step) => step.kind === "volume").length;
		toast.success("Cleanup finished", {
			id,
			...(failed.length > 0 ? STICKY : {}),
			description: [
				`Freed ${freed}`,
				kept ? `${kept} volume${kept === 1 ? "" : "s"} kept` : "",
				failed.some((step) => step.kind === "images") ? "images not pruned" : "",
			]
				.filter(Boolean)
				.join(" · "),
			action: { label: "Details", onClick: details },
		});
		return;
	}

	const names = [...new Set(run.steps.map((step) => step.server.name))];
	const target = names.length === 1 && first ? first.server.name : `${names.length} servers`;
	if (run.kind === "remove") {
		const cancelled = run.steps.filter((step) => step.state === "cancelled").length;
		const skipped = cancelled ? ` · ${cancelled} cancelled` : "";
		if (failed.length === 0) {
			const removed = run.steps.some((step) => step.state === "done");
			toast.success(removed ? "Images removed" : "Removal cancelled", {
				id,
				description: `${target} · freed ${freed}${skipped}`,
			});
			return;
		}
		toast.error("Removal finished with problems", {
			id,
			...STICKY,
			description: `${target} · freed ${freed} · ${failed.length} failed${skipped}`,
			action: { label: "Details", onClick: details },
		});
		return;
	}
	if (failed.length === 0) {
		toast.success("Images pruned", { id, description: `${target} · freed ${freed}` });
		return;
	}
	if (run.steps.length === 1) {
		toast.error("Prune failed", {
			id,
			...STICKY,
			description: `${target} · ${failed[0]?.error ?? ""}`,
			action: { label: "Retry", onClick: retry },
		});
		return;
	}
	toast.error("Prune finished with problems", {
		id,
		...STICKY,
		description: `${target} · freed ${freed} · ${failed.length} failed`,
		action: { label: "Details", onClick: details },
	});
}

function CleanupToasts() {
	const runs = useCleanupStore((state) => state.runs);
	const view = useCleanupStore((state) => state.view);
	const openRun = useCleanupStore((state) => state.openRun);
	const retry = useCleanupStore((state) => state.retry);
	const markAnnounced = useCleanupStore((state) => state.markAnnounced);
	const queryClient = useQueryClient();
	const follow = useBackToApp();

	useEffect(() => {
		for (const [runID, toastID] of cleanupResults) {
			if (runs[runID]?.finished) continue;
			toast.dismiss(toastID);
			cleanupResults.delete(runID);
		}
		for (const run of Object.values(runs)) {
			if (!run.finished || run.announced) continue;
			for (const queryKey of [
				["images-list"],
				["collection", "images"],
				["collection", "volumes"],
			]) {
				void queryClient.invalidateQueries({ queryKey });
			}
			if (!(view?.type === "run" && view.runID === run.id)) {
				const toastID = announcementID(`cleanup:${run.id}`);
				cleanupResults.set(run.id, toastID);
				announce(
					run,
					toastID,
					follow(() => openRun(run.id)),
					follow(() => retry(run.id, "images")),
				);
			}
			markAnnounced(run.id);
		}
	}, [runs, view, openRun, retry, markAnnounced, queryClient, follow]);

	return null;
}

function byRef(jobs: Record<string, PullJob>): Map<string, PullJob[]> {
	const grouped = new Map<string, PullJob[]>();
	for (const job of Object.values(jobs)) {
		grouped.set(job.ref, [...(grouped.get(job.ref) ?? []), job]);
	}
	return grouped;
}

function progressText(jobs: PullJob[], nameOf: (id: string) => string): string {
	const [only] = jobs;
	if (jobs.length === 1 && only) return `${nameOf(only.serverID)} · ${pullPercent(only)}%`;
	const done = jobs.filter((job) => job.phase === "done").length;
	const failed = jobs.filter((job) => job.phase === "failed").length;
	const parts = [done ? `${done} done` : "", failed ? `${failed} failed` : ""].filter(Boolean);
	const average = Math.round(jobs.reduce((sum, job) => sum + pullPercent(job), 0) / jobs.length);
	return `${jobs.length} servers · ${parts.length ? parts.join(", ") : `${average}%`}`;
}

function PullToasts() {
	const tracked = useRef(new Set<string>());
	const jobs = usePullStore((state) => state.jobs);
	const view = usePullStore((state) => state.view);
	const open = usePullStore((state) => state.open);
	const forget = usePullStore((state) => state.forget);
	const markAnnounced = usePullStore((state) => state.markAnnounced);
	const queryClient = useQueryClient();
	const { data: servers } = useServers();
	const follow = useBackToApp();

	useEffect(() => {
		const shown = tracked.current;
		return () => {
			for (const ref of shown) toast.dismiss(`pull:${ref}`);
			shown.clear();
		};
	}, []);

	useEffect(() => {
		const toasted = tracked.current;
		const nameOf = (id: string) => servers?.find((server) => server.id === id)?.name ?? id;
		const grouped = byRef(jobs);
		const untrack = (ref: string) => {
			if (toasted.delete(ref)) toast.dismiss(`pull:${ref}`);
		};

		for (const ref of toasted) {
			if (!grouped.has(ref)) untrack(ref);
		}

		for (const [ref, group] of grouped) {
			const running = group.some(isPullActive);
			const fresh = group.some((job) => !isPullActive(job) && !job.announced);
			const visible = view?.ref === ref;
			const reopen: PullView = {
				ref,
				serverIDs: group.map((job) => job.serverID),
				fleet: group.length > 1,
			};
			const action = { label: "View", onClick: follow(() => open(reopen)) };
			const previous = pullResults.get(ref);
			if (running && previous) {
				toast.dismiss(previous);
				pullResults.delete(ref);
			}

			if (!running && fresh) {
				void queryClient.invalidateQueries({ queryKey: ["images-list"] });
				void queryClient.invalidateQueries({ queryKey: ["collection", "images"] });
			}

			if (visible) {
				untrack(ref);
				if (!running && fresh) markAnnounced(ref);
				continue;
			}

			if (running) {
				toasted.add(ref);
				toast(`Pulling ${ref}`, {
					id: `pull:${ref}`,
					description: progressText(group, nameOf),
					icon: <LoaderCircle className="size-4 animate-spin text-muted-foreground" />,
					duration: Number.POSITIVE_INFINITY,
					action,
				});
				continue;
			}

			if (!fresh) continue;
			untrack(ref);
			const failed = group.filter((job) => job.phase === "failed");
			const [first] = group;
			if (failed.length === 0) {
				toast.success(`Pulled ${ref}`, {
					id: announcementID(`pull-result:${ref}`),
					description:
						group.length === 1 && first ? nameOf(first.serverID) : `${group.length} servers`,
				});
				forget(ref);
				continue;
			}
			const resultID = announcementID(`pull-result:${ref}`);
			pullResults.set(ref, resultID);
			toast.error(group.length === 1 ? "Pull failed" : "Pull finished with errors", {
				id: resultID,
				...STICKY,
				description:
					group.length === 1 && first
						? `${nameOf(first.serverID)} · ${first.error}`
						: `${ref} · ${group.length - failed.length} of ${group.length} servers`,
				action,
			});
			markAnnounced(ref);
		}
	}, [jobs, view, servers, open, forget, markAnnounced, queryClient, follow]);

	return null;
}
