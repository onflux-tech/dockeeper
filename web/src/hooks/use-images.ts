import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { failToast } from "@/lib/toast";
import { getAccessToken } from "@/lib/api";

export interface ImageListItem {
	id: string;
	server: string;
	image_id: string;
	tags: unknown;
	size: number;
	in_use: boolean;
	created_at: string;
	image_created_at: string;
	containers: number;
}

export function useImagesList(enabled = true) {
	return useQuery<ImageListItem[]>({
		queryKey: ["images-list"],
		queryFn: async () => {
			const token = getAccessToken();
			const res = await fetch("/api/dk/images", {
				headers: token ? { Authorization: token } : {},
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || res.statusText);
			}
			return res.json();
		},
		enabled,
		refetchInterval: 30_000,
	});
}

function invalidateImages(queryClient: QueryClient) {
	void queryClient.invalidateQueries({ queryKey: ["collection", "images"] });
	void queryClient.invalidateQueries({ queryKey: ["images-list"] });
}

// ── Remove Image ────────────────────────────────────

export function useImageRemove() {
	const queryClient = useQueryClient();

	return useMutation<unknown, Error, { id: string; force?: boolean }>({
		mutationFn: async ({ id, force }) => {
			const token = getAccessToken();
			const params = force ? "?force=true" : "";
			const res = await fetch(`/api/dk/images/${id}${params}`, {
				method: "DELETE",
				headers: token ? { Authorization: token } : {},
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Remove failed");
			}
			return res.json();
		},
		onSuccess: () => {
			invalidateImages(queryClient);
			toast.success("Image removed");
		},
		onError: (err) => {
			failToast(`Remove failed: ${err.message}`);
		},
	});
}
