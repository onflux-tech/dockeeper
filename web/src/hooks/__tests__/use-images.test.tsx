import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useImagesList } from "../use-images";

function createClient() {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapper(client: QueryClient) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
	};
}

function jsonResponse(body: unknown) {
	return { ok: true, json: async () => body };
}

const IMAGES = [
	{
		id: "img1",
		server: "s1",
		image_id: "nginx:latest",
		tags: [],
		size: 10,
		in_use: true,
		created_at: "",
	},
];

describe("useImagesList", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("loads the image list", async () => {
		const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(IMAGES));
		vi.stubGlobal("fetch", fetchMock);

		const { result } = renderHook(() => useImagesList(), {
			wrapper: wrapper(createClient()),
		});

		await waitFor(() => expect(result.current.data).toEqual(IMAGES));
		expect(String(fetchMock.mock.calls[0][0])).toBe("/api/dk/images");
	});

	it("does not fetch when disabled", async () => {
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);

		const { result } = renderHook(() => useImagesList(false), {
			wrapper: wrapper(createClient()),
		});

		await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
