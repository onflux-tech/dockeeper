import { parseJson } from "@/lib/container-view";
import type { ImageListItem } from "@/hooks/use-images";
import type { ServerRecord } from "@/types/pocketbase";

export type ImageState = "used" | "unused" | "dangling";

export interface ImageBucket {
	count: number;
	size: number;
}

export function imageTags(image: Pick<ImageListItem, "tags">): string[] {
	const tags = parseJson(image.tags);
	return Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === "string") : [];
}

function namedTags(image: Pick<ImageListItem, "tags">): string[] {
	return imageTags(image).filter((tag) => !tag.endsWith(":<none>") && tag !== "<none>");
}

export function imageState(image: ImageListItem): ImageState {
	if (image.in_use) return "used";
	return namedTags(image).length === 0 ? "dangling" : "unused";
}

export function imageName(image: Pick<ImageListItem, "tags" | "image_id">): string {
	return namedTags(image)[0] ?? `<none> ${image.image_id.slice(0, 8)}`;
}

export function splitReference(reference: string): { repository: string; tag: string } {
	const colon = reference.lastIndexOf(":");
	if (reference.startsWith("<none>") || colon <= reference.lastIndexOf("/")) {
		return { repository: reference, tag: "" };
	}
	return { repository: reference.slice(0, colon), tag: reference.slice(colon + 1) };
}

export type ImageStateFilter = "all" | "used" | "unused";
export type ImageSortKey = "name" | "server" | "id" | "size" | "in_use" | "created";

export const IMAGE_SORT_LABELS: Record<ImageSortKey, string> = {
	name: "Image",
	server: "Server",
	id: "Image ID",
	size: "Size",
	in_use: "In use",
	created: "Created",
};

export function selectionSummary(images: ImageListItem[]) {
	return {
		servers: new Set(images.map((image) => image.server)).size,
		size: images.reduce((sum, image) => sum + image.size, 0),
	};
}

export function shortImageID(id: string): string {
	return id.replace(/^sha256:/, "").slice(0, 12);
}

export function filterImages(
	images: ImageListItem[],
	{ state, server, query }: { state: ImageStateFilter; server: string; query: string },
): ImageListItem[] {
	const needle = query.trim().toLowerCase();
	const id = needle.replace(/^sha256:/, "");
	return images.filter((image) => {
		if (server !== "all" && image.server !== server) return false;
		if (state !== "all" && (state === "used") !== (imageState(image) === "used")) return false;
		if (!needle) return true;
		return (
			imageTags(image).some((tag) => tag.toLowerCase().includes(needle)) ||
			imageName(image).toLowerCase().includes(needle) ||
			image.image_id
				.toLowerCase()
				.replace(/^sha256:/, "")
				.includes(id)
		);
	});
}

export function sortImages(
	images: ImageListItem[],
	key: ImageSortKey,
	dir: "asc" | "desc",
	serverName: (id: string) => string,
): ImageListItem[] {
	const compare: Record<ImageSortKey, (a: ImageListItem, b: ImageListItem) => number> = {
		name: (a, b) => imageName(a).localeCompare(imageName(b)),
		server: (a, b) => serverName(a.server).localeCompare(serverName(b.server)),
		id: (a, b) => a.image_id.localeCompare(b.image_id),
		size: (a, b) => a.size - b.size,
		in_use: (a, b) => a.containers - b.containers || Number(a.in_use) - Number(b.in_use),
		created: (a, b) => (a.image_created_at || "").localeCompare(b.image_created_at || ""),
	};
	const sign = dir === "asc" ? 1 : -1;
	return [...images].sort(
		(a, b) => sign * compare[key](a, b) || imageName(a).localeCompare(imageName(b)),
	);
}

function bucket(images: ImageListItem[]): ImageBucket {
	return { count: images.length, size: images.reduce((sum, image) => sum + image.size, 0) };
}

export function imageTotals(images: ImageListItem[]) {
	return {
		total: bucket(images),
		used: bucket(images.filter((image) => imageState(image) === "used")),
		unused: bucket(images.filter((image) => imageState(image) !== "used")),
		dangling: bucket(images.filter((image) => imageState(image) === "dangling")),
	};
}

export function serverBlockedReason(server: ServerRecord | undefined): string {
	if (!server) return "unavailable";
	if (server.orchestrator === "none") return "host only · no Docker";
	return server.status === "online" ? "" : "offline";
}
