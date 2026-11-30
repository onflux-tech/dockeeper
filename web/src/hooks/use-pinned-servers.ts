import { useCallback, useState } from "react";
import type { ServerRecord } from "@/types/pocketbase";

const STORAGE_KEY = "dockeeper.pinned-servers";

function readPinned(): string[] {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter((id): id is string => typeof id === "string");
	} catch {
		return [];
	}
}

export function orderByPinned(servers: ServerRecord[], pinned: string[]): ServerRecord[] {
	return [
		...servers.filter((server) => pinned.includes(server.id)),
		...servers.filter((server) => !pinned.includes(server.id)),
	];
}

export function usePinnedServers() {
	const [pinned, setPinned] = useState<string[]>(readPinned);

	const isPinned = useCallback((serverID: string) => pinned.includes(serverID), [pinned]);

	const toggle = useCallback(
		(serverID: string) => {
			const next = pinned.includes(serverID)
				? pinned.filter((id) => id !== serverID)
				: [...pinned, serverID];
			setPinned(next);
			try {
				localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
			} catch {
				return;
			}
		},
		[pinned],
	);

	return { pinned, isPinned, toggle };
}
