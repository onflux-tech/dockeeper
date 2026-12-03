import { describe, expect, it } from "vitest";
import {
	filterImages,
	imageName,
	imageState,
	imageTags,
	imageTotals,
	sortImages,
	splitReference,
	type ImageSortKey,
} from "../image-view";
import type { ImageListItem } from "@/hooks/use-images";

const image = (extra: Partial<ImageListItem>) =>
	({
		id: "1",
		image_id: "9f2c1d0a1234",
		tags: [],
		size: 100,
		in_use: false,
		containers: 0,
		...extra,
	}) as ImageListItem;

describe("image view", () => {
	it("recognises dangling, unused and used images", () => {
		expect(imageState(image({}))).toBe("dangling");
		expect(imageState(image({ tags: ["repo:<none>"] }))).toBe("dangling");
		expect(imageState(image({ tags: ["repo:1.0"] }))).toBe("unused");
		expect(imageState(image({ in_use: true }))).toBe("used");
	});

	it("names images by tag and falls back to the short id", () => {
		expect(imageTags(image({ tags: JSON.stringify(["a:1", "a:latest"]) }))).toEqual([
			"a:1",
			"a:latest",
		]);
		expect(imageName(image({ tags: ["repo:<none>", "repo:2.0"] }))).toBe("repo:2.0");
		expect(imageName(image({}))).toBe("<none> 9f2c1d0a");
	});

	it("filters by state, server and any tag or id", () => {
		const list = [
			image({ id: "a", server: "s1", tags: ["api:1", "api:stable"], in_use: true }),
			image({ id: "b", server: "s2", tags: ["web:2"], image_id: "abcdef123456" }),
		];
		const ids = (filter: Parameters<typeof filterImages>[1]) =>
			filterImages(list, filter).map((item) => item.id);

		expect(ids({ state: "all", server: "all", query: "" })).toEqual(["a", "b"]);
		expect(ids({ state: "used", server: "all", query: "" })).toEqual(["a"]);
		expect(ids({ state: "unused", server: "all", query: "" })).toEqual(["b"]);
		expect(ids({ state: "all", server: "s2", query: "" })).toEqual(["b"]);
		expect(ids({ state: "all", server: "all", query: "STABLE" })).toEqual(["a"]);
		expect(ids({ state: "all", server: "all", query: "sha256:abcdef" })).toEqual(["b"]);
	});

	it("sorts by each column in both directions", () => {
		const list = [
			image({ id: "a", server: "s1", tags: ["b:1"], size: 5, image_created_at: "2026-01-02" }),
			image({ id: "b", server: "s2", tags: ["a:1"], size: 9, image_created_at: "2026-01-01" }),
		];
		const names: Record<string, string> = { s1: "PROD", s2: "DEV" };
		const ids = (key: ImageSortKey, dir: "asc" | "desc") =>
			sortImages(list, key, dir, (id) => names[id] ?? id).map((item) => item.id);

		expect(ids("size", "desc")).toEqual(["b", "a"]);
		expect(ids("name", "asc")).toEqual(["b", "a"]);
		expect(ids("server", "asc")).toEqual(["b", "a"]);
		expect(ids("created", "desc")).toEqual(["a", "b"]);
		expect(ids("size", "asc")).toEqual(["a", "b"]);
	});

	it("splits a reference into repository and tag", () => {
		expect(splitReference("localhost:5000/web:1.0")).toEqual({
			repository: "localhost:5000/web",
			tag: "1.0",
		});
		expect(splitReference("localhost:5000/web")).toEqual({
			repository: "localhost:5000/web",
			tag: "",
		});
		expect(splitReference("<none> 9f2c1d0a")).toEqual({ repository: "<none> 9f2c1d0a", tag: "" });
	});

	it("totals used, unused and dangling space", () => {
		expect(
			imageTotals([
				image({ in_use: true, size: 50, tags: ["a:1"] }),
				image({ size: 20, tags: ["b:1"] }),
				image({ size: 5 }),
			]),
		).toEqual({
			total: { count: 3, size: 75 },
			used: { count: 1, size: 50 },
			unused: { count: 2, size: 25 },
			dangling: { count: 1, size: 5 },
		});
	});
});
