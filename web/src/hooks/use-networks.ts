import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { dkRequest } from "@/lib/dk-request";
import pb from "@/lib/pb";
import { findRecordByName } from "@/lib/find-record";
import { eqFilter } from "@/lib/pocketbase-filters";
import type { NetworkRecord } from "@/types/pocketbase";

export interface CreateNetworkInput {
	server_id: string;
	name: string;
	driver: string;
	subnet?: string;
	gateway?: string;
	internal?: boolean;
}

interface NetworkResponse {
	network_id?: string;
	success: boolean;
	error?: string;
}

function send(url: string, method: string, body?: unknown) {
	return dkRequest<NetworkResponse>(url, { method, body });
}

function invalidateNetworks(queryClient: QueryClient) {
	for (const queryKey of [
		["collection", "networks"],
		["collection", "containers"],
		["server-containers"],
	]) {
		void queryClient.invalidateQueries({ queryKey });
	}
}

export function useServerNetworks(serverID: string | undefined, enabled = true) {
	return useQuery({
		queryKey: ["collection", "networks", { server: serverID, full: true }],
		queryFn: () =>
			pb
				.collection("networks")
				.getFullList<NetworkRecord>({ filter: eqFilter("server", serverID), sort: "name" }),
		enabled: enabled && !!serverID,
		refetchInterval: 30_000,
	});
}

export function useCreateNetwork() {
	const queryClient = useQueryClient();

	return useMutation<NetworkResponse, Error, CreateNetworkInput>({
		mutationFn: (input) => send("/api/dk/networks", "POST", input),
		onSuccess: () => invalidateNetworks(queryClient),
	});
}

export function useRemoveNetwork() {
	const queryClient = useQueryClient();

	return useMutation<NetworkResponse, Error, string>({
		mutationFn: (id) => send(`/api/dk/networks/${id}`, "DELETE"),
		onSuccess: () => invalidateNetworks(queryClient),
	});
}

export function useRemoveNetworkByName() {
	const queryClient = useQueryClient();

	return useMutation<NetworkResponse, Error, { serverID: string; name: string }>({
		mutationFn: async ({ serverID, name }) =>
			send(`/api/dk/networks/${await findRecordByName("networks", serverID, name)}`, "DELETE"),
		onSuccess: () => invalidateNetworks(queryClient),
	});
}

export function useConnectContainer() {
	const queryClient = useQueryClient();

	return useMutation<NetworkResponse, Error, { networkId: string; containerId: string }>({
		mutationFn: ({ networkId, containerId }) =>
			send(`/api/dk/networks/${networkId}/connect`, "POST", { container_id: containerId }),
		onSuccess: () => invalidateNetworks(queryClient),
	});
}

export function useDisconnectContainer() {
	const queryClient = useQueryClient();

	return useMutation<NetworkResponse, Error, { networkId: string; containerId: string }>({
		mutationFn: ({ networkId, containerId }) =>
			send(`/api/dk/networks/${networkId}/disconnect`, "POST", { container_id: containerId }),
		onSuccess: () => invalidateNetworks(queryClient),
	});
}
