import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getAccessToken } from "@/lib/api";
import queryClientSingleton from "@/lib/query-client";

export interface ValidationError {
	line: number;
	column: number;
	message: string;
	field: string;
}

export interface ValidateResult {
	valid: boolean;
	errors: ValidationError[];
}

export interface ComposeStackSummary {
	id: string;
	server: string;
	name: string;
	status: "running" | "stopped" | "partial";
	source: "managed" | "imported";
	services_count: number;
	deployed_at: string;
	created: string;
}

export interface ComposeStackDetail extends ComposeStackSummary {
	yaml_content: string;
	updated: string;
}

export interface StackImportResult {
	id?: string;
	name: string;
	status: "imported" | "skipped" | "failed";
	services_count: number;
	services: string[];
	error?: string;
}

interface RawStackImportResult {
	id?: string;
	name: string;
	status: "imported" | "skipped" | "failed";
	services_count: number;
	services: string[] | null;
	error?: string;
}

interface RawImportResult {
	imported: RawStackImportResult[] | null;
	results?: RawStackImportResult[] | null;
}

export interface ImportResult {
	imported: StackImportResult[];
	results: StackImportResult[];
}

function normalizeImportEntry(entry: RawStackImportResult): StackImportResult {
	return {
		...entry,
		services: entry.services ?? [],
	};
}

export function useComposeStacks(serverId?: string) {
	return useQuery<ComposeStackSummary[]>({
		queryKey: ["compose", "stacks", serverId ?? "all"],
		queryFn: async () => {
			const token = getAccessToken();
			const url = serverId
				? `/api/dk/compose?server_id=${encodeURIComponent(serverId)}`
				: "/api/dk/compose";
			const res = await fetch(url, {
				headers: token ? { Authorization: token } : {},
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Failed to load stacks");
			}
			const data = (await res.json()) as ComposeStackSummary[] | null;
			return data ?? [];
		},
	});
}

export function useComposeStack(stackId?: string) {
	return useQuery<ComposeStackDetail>({
		queryKey: ["compose", "stack", stackId ?? ""],
		enabled: !!stackId,
		queryFn: async () => {
			const token = getAccessToken();
			const res = await fetch(`/api/dk/compose/${stackId}`, {
				headers: token ? { Authorization: token } : {},
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Failed to load stack");
			}
			return res.json();
		},
	});
}

export function useValidateCompose() {
	return useMutation<ValidateResult, Error, string>({
		mutationFn: async (yamlContent) => {
			const token = getAccessToken();
			const res = await fetch("/api/dk/compose/validate", {
				method: "POST",
				headers: {
					"Content-Type": "text/plain",
					...(token ? { Authorization: token } : {}),
				},
				body: yamlContent,
			});
			if (!res.ok && res.status !== 422) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Validation failed");
			}
			const data = (await res.json()) as {
				valid: boolean;
				errors: ValidationError[] | null;
			};
			return {
				valid: data.valid,
				errors: data.errors ?? [],
			};
		},
		onError: (err) => {
			toast.error(`Validation failed: ${err.message}`);
		},
	});
}

export function useImportStacks() {
	const queryClient = useQueryClient();

	return useMutation<ImportResult, Error, string>({
		mutationFn: async (serverId) => {
			const token = getAccessToken();
			const res = await fetch(`/api/dk/servers/${serverId}/compose/import`, {
				method: "POST",
				headers: token ? { Authorization: token } : {},
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Import failed");
			}
			const raw = (await res.json()) as RawImportResult;
			const imported = (raw.imported ?? []).map(normalizeImportEntry);
			const results = (raw.results ?? raw.imported ?? []).map(normalizeImportEntry);
			return { imported, results };
		},
		onSuccess: (data) => {
			void queryClient.invalidateQueries({ queryKey: ["compose"] });
			void queryClient.invalidateQueries({ queryKey: ["collection", "compose_stacks"] });
			void queryClient.invalidateQueries({ queryKey: ["collection", "containers"] });

			if (data.results.length === 0) {
				toast.info("No compose stacks found on host");
				return;
			}

			const importedCount = data.results.filter((r) => r.status === "imported").length;
			const skippedCount = data.results.filter((r) => r.status === "skipped").length;
			const failedCount = data.results.filter((r) => r.status === "failed").length;

			const parts: string[] = [];
			if (importedCount > 0) parts.push(`Imported ${importedCount}`);
			if (skippedCount > 0) parts.push(`Skipped ${skippedCount}`);
			if (failedCount > 0) parts.push(`Failed ${failedCount}`);

			if (failedCount > 0 && importedCount === 0) {
				toast.error(parts.join(" · "));
			} else {
				toast.success(parts.join(" · "));
			}
		},
		onError: (err) => {
			toast.error(`Import failed: ${err.message}`);
		},
	});
}

interface CreateStackInput {
	server_id: string;
	name: string;
	yaml_content: string;
}

interface StackResponse {
	id: string;
	server: string;
	name: string;
	status: string;
}

export function useCreateStack() {
	const queryClient = useQueryClient();

	return useMutation<StackResponse, Error, CreateStackInput>({
		mutationFn: async (input) => {
			const token = getAccessToken();
			const res = await fetch("/api/dk/compose", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					...(token ? { Authorization: token } : {}),
				},
				body: JSON.stringify(input),
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Create failed");
			}
			return res.json();
		},
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["compose"] });
			void queryClient.invalidateQueries({ queryKey: ["collection", "compose_stacks"] });
			toast.success("Stack created");
		},
		onError: (err) => {
			toast.error(`Create failed: ${err.message}`);
		},
	});
}

export function useUpdateStack() {
	const queryClient = useQueryClient();

	return useMutation<StackResponse, Error, { id: string; yaml_content: string }>({
		mutationFn: async ({ id, yaml_content }) => {
			const token = getAccessToken();
			const res = await fetch(`/api/dk/compose/${id}`, {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					...(token ? { Authorization: token } : {}),
				},
				body: JSON.stringify({ yaml_content }),
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Update failed");
			}
			return res.json();
		},
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["compose"] });
			void queryClient.invalidateQueries({ queryKey: ["collection", "compose_stacks"] });
			toast.success("Stack updated");
		},
		onError: (err) => {
			toast.error(`Update failed: ${err.message}`);
		},
	});
}

export function useDeleteStack() {
	const queryClient = useQueryClient();

	return useMutation<unknown, Error, string>({
		mutationFn: async (id) => {
			const token = getAccessToken();
			const res = await fetch(`/api/dk/compose/${id}`, {
				method: "DELETE",
				headers: token ? { Authorization: token } : {},
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({ error: res.statusText }));
				throw new Error(body.error || "Delete failed");
			}
			return res.json();
		},
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: ["compose"] });
			void queryClient.invalidateQueries({ queryKey: ["collection", "compose_stacks"] });
			void queryClient.invalidateQueries({ queryKey: ["collection", "containers"] });
			toast.success("Stack deleted");
		},
		onError: (err) => {
			toast.error(`Delete failed: ${err.message}`);
		},
	});
}

export interface ComposeOutputEvent {
	line?: string;
	stream?: string;
	done?: boolean;
	exit_code?: number;
	error?: string;
}

export async function streamComposeOp(
	stackId: string,
	operation: "up" | "down" | "pull",
	onOutput: (ev: ComposeOutputEvent) => void,
	signal?: AbortSignal,
): Promise<void> {
	const token = getAccessToken();
	const res = await fetch(`/api/dk/compose/${stackId}/${operation}`, {
		headers: token ? { Authorization: token } : {},
		signal,
	});

	if (!res.ok) {
		const body = await res.json().catch(() => ({ error: res.statusText }));
		throw new Error(body.error || `Compose ${operation} failed`);
	}

	const reader = res.body?.getReader();
	if (!reader) throw new Error("No response body");

	const decoder = new TextDecoder();
	let buffer = "";
	let eventType = "";

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;

			buffer += decoder.decode(value, { stream: true });
			const lines = buffer.split("\n");
			buffer = lines.pop() ?? "";

			for (const line of lines) {
				if (line.startsWith("event: ")) {
					eventType = line.slice(7);
				} else if (line.startsWith("data: ")) {
					const data = line.slice(6);
					if (eventType === "output" || eventType === "error") {
						try {
							onOutput(JSON.parse(data) as ComposeOutputEvent);
						} catch {
							onOutput({ line: data });
						}
					} else if (eventType === "done") {
						try {
							const parsed = JSON.parse(data) as { exit_code?: number };
							onOutput({ done: true, exit_code: parsed.exit_code ?? 0 });
						} catch {
							onOutput({ done: true, exit_code: 0 });
						}
					}
					eventType = "";
				}
			}
		}
	} finally {
		void queryClientSingleton.invalidateQueries({ queryKey: ["compose"] });
		void queryClientSingleton.invalidateQueries({ queryKey: ["collection", "compose_stacks"] });
		void queryClientSingleton.invalidateQueries({ queryKey: ["collection", "containers"] });
	}
}
