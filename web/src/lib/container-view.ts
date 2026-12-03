import type { ServerContainer } from "@/types/pocketbase";

export function parseJson(value: unknown): unknown {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
}

export function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

export function containerName(container: Pick<ServerContainer, "name">): string {
	return container.name.replace(/^\//, "");
}

export function byContainerName(a: ServerContainer, b: ServerContainer): number {
	return containerName(a).localeCompare(containerName(b));
}

export function mountedVolumes(container: Pick<ServerContainer, "volumes">): string[] {
	const mounts = parseJson(container.volumes);
	if (!Array.isArray(mounts)) return [];
	return mounts
		.map((mount) => asRecord(mount))
		.filter((mount) => mount?.Type === "volume")
		.map((mount) => String(mount?.Name ?? ""))
		.filter(Boolean);
}
