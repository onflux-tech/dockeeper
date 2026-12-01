import { useSyncExternalStore } from "react";

export interface ActiveAgentUpdate {
	phase: "updating" | "restarting";
	fromVersion: string;
	toVersion: string;
}

const listeners = new Set<() => void>();
const stateMap = new Map<string, ActiveAgentUpdate>();

function notify() {
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function setServerAgentUpdateState(serverID: string, next: ActiveAgentUpdate | null) {
	if (!serverID) return;
	const prev = stateMap.get(serverID) ?? null;
	if (
		prev === next ||
		(prev &&
			next &&
			prev.phase === next.phase &&
			prev.fromVersion === next.fromVersion &&
			prev.toVersion === next.toVersion)
	) {
		return;
	}
	if (next) {
		stateMap.set(serverID, next);
	} else {
		stateMap.delete(serverID);
	}
	notify();
}

export function useServerAgentUpdateState(serverID: string): ActiveAgentUpdate | null {
	return useSyncExternalStore(
		subscribe,
		() => stateMap.get(serverID) ?? null,
		() => null,
	);
}
