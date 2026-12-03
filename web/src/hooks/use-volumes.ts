import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { failToast } from "@/lib/toast";
import { dkRequest } from "@/lib/dk-request";
import { findRecordByName } from "@/lib/find-record";
import pb from "@/lib/pb";
import { eqFilter } from "@/lib/pocketbase-filters";
import type { VolumeRecord } from "@/types/pocketbase";
import type { VolumeCascadeOptions } from "@/components/cascade-delete-dialog";

interface VolumeResponse {
	name?: string;
	success: boolean;
	error?: string;
}

export interface InspectResponse {
	name: string;
	driver: string;
	mountpoint: string;
	size_bytes: number;
	labels: Record<string, string>;
	created_at: string;
	success: boolean;
	error?: string;
}

interface CreateVolumeInput {
	server_id: string;
	name: string;
	driver: string;
	driver_opts?: Record<string, string>;
}

function inspectVolume(id: string) {
	return dkRequest<InspectResponse>(`/api/dk/volumes/${id}/inspect`);
}

export function useServerVolumes(serverID: string | undefined, enabled = true) {
	return useQuery({
		queryKey: ["collection", "volumes", { server: serverID, full: true }],
		queryFn: () =>
			pb
				.collection("volumes")
				.getFullList<VolumeRecord>({ filter: eqFilter("server", serverID), sort: "name" }),
		enabled: enabled && !!serverID,
		refetchInterval: 30_000,
	});
}

export function useCreateVolume() {
	const queryClient = useQueryClient();

	return useMutation<VolumeResponse, Error, CreateVolumeInput>({
		mutationFn: (input) => dkRequest("/api/dk/volumes", { method: "POST", body: input }),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["collection", "volumes"] });
		},
	});
}

export function useRemoveVolumeByName() {
	const queryClient = useQueryClient();

	return useMutation<VolumeResponse, Error, { serverID: string; name: string }>({
		mutationFn: async ({ serverID, name }) =>
			dkRequest(`/api/dk/volumes/${await findRecordByName("volumes", serverID, name)}`, {
				method: "DELETE",
				body: { force: false },
			}),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["collection", "volumes"] });
		},
	});
}

export function useRemoveVolume() {
	const queryClient = useQueryClient();

	return useMutation<
		VolumeResponse,
		Error,
		{ id: string; force?: boolean; cascade_options?: VolumeCascadeOptions }
	>({
		mutationFn: ({ id, force, cascade_options }) =>
			dkRequest(`/api/dk/volumes/${id}`, {
				method: "DELETE",
				body: { force: force ?? false, ...(cascade_options ? { cascade_options } : {}) },
			}),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["collection", "volumes"] });
			toast.success("Volume removed");
		},
		onError: (err) => {
			failToast(`Remove failed: ${err.message}`);
		},
	});
}

export function useInspectVolume() {
	return useMutation<InspectResponse, Error, string>({ mutationFn: inspectVolume });
}

export function useVolumeInspect(id: string) {
	return useQuery({
		queryKey: ["volume-inspect", id],
		queryFn: () => inspectVolume(id),
		retry: false,
		gcTime: 0,
	});
}
