import { useCallback, useSyncExternalStore } from "react";
import type { ServerRecord } from "@/types/pocketbase";

const STORAGE_KEY = "dockeeper.pinned-servers";
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedList: string[] = [];

function parsePinned(raw: string | null): string[] {
	if (!raw) return [];
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((id): id is string => typeof id === "string");
	} catch {
		return [];
	}
}

function getSnapshot(): string[] {
	let raw: string | null = null;
	try {
		raw = localStorage.getItem(STORAGE_KEY);
	} catch {
		raw = null;
	}
	if (raw !== cachedRaw) {
		cachedRaw = raw;
		cachedList = parsePinned(raw);
	}
	return cachedList;
}

function notify() {
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	function onStorage(event: StorageEvent) {
		if (event.key === null || event.key === STORAGE_KEY) {
			listener();
		}
	}
	if (typeof window !== "undefined") {
		window.addEventListener("storage", onStorage);
	}
	return () => {
		listeners.delete(listener);
		if (typeof window !== "undefined") {
			window.removeEventListener("storage", onStorage);
		}
	};
}

export function orderByPinned(servers: ServerRecord[], pinned: string[]): ServerRecord[] {
	return [
		...servers.filter((server) => pinned.includes(server.id)),
		...servers.filter((server) => !pinned.includes(server.id)),
	];
}

export function usePinnedServers() {
	const pinned = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

	const isPinned = useCallback((serverID: string) => pinned.includes(serverID), [pinned]);

	const toggle = useCallback((serverID: string) => {
		const current = getSnapshot();
		const next = current.includes(serverID)
			? current.filter((id) => id !== serverID)
			: [...current, serverID];
		const raw = JSON.stringify(next);
		cachedRaw = raw;
		cachedList = next;
		try {
			localStorage.setItem(STORAGE_KEY, raw);
		} catch {
			notify();
			return;
		}
		notify();
	}, []);

	return { pinned, isPinned, toggle };
}
