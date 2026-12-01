import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getAccessToken } from "@/lib/api";
import pb from "@/lib/pb";
import type { BlackoutWindowRecord, ServerRecord, SettingRecord } from "@/types/pocketbase";

export { isDevAgentVersion } from "@/lib/version";

// ── Helpers ──────────────────────────────────────────────

function authHeaders(json = false): Record<string, string> {
	const token = getAccessToken();
	const h: Record<string, string> = {};
	if (token) h["Authorization"] = token;
	if (json) h["Content-Type"] = "application/json";
	return h;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
	const res = await fetch(url, init);
	if (!res.ok) {
		const body = await res.json().catch(() => ({ error: res.statusText }));
		throw new Error(body.error || res.statusText);
	}
	return res.json();
}

// ── Settings Queries ─────────────────────────────────────

export function useSettings(enabled = true) {
	return useQuery<SettingRecord[]>({
		queryKey: ["settings"],
		queryFn: async () => {
			const result = await pb.collection("settings").getFullList();
			return result as SettingRecord[];
		},
		enabled,
	});
}

/** Get a setting value by key from the settings list. */
export function getSettingValue(settings: SettingRecord[] | undefined, key: string): string {
	const rec = settings?.find((s) => s.key === key);
	if (!rec) return "";
	if (typeof rec.value === "string") return rec.value;
	return String(rec.value ?? "");
}

// ── Settings Mutations ───────────────────────────────────

export function useSaveSettings() {
	const qc = useQueryClient();
	return useMutation<void, Error, Record<string, string>>({
		mutationFn: async (keyValues) => {
			const existing = await pb.collection("settings").getFullList();
			const existingMap = new Map(existing.map((r) => [r.key, r.id]));

			for (const [key, value] of Object.entries(keyValues)) {
				const id = existingMap.get(key);
				if (id) {
					await pb.collection("settings").update(id, { value });
				} else {
					await pb.collection("settings").create({ key, value });
				}
			}
		},
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["settings"] });
			toast.success("Settings saved");
		},
		onError: (err) => toast.error(`Save failed: ${err.message}`),
	});
}

// ── Password Change ──────────────────────────────────────

interface ChangePasswordInput {
	current_password: string;
	new_password: string;
}

export function useChangePassword() {
	return useMutation<{ status: string }, Error, ChangePasswordInput>({
		mutationFn: (input) =>
			fetchJson("/api/dk/auth/password", {
				method: "POST",
				headers: authHeaders(true),
				body: JSON.stringify(input),
			}),
		onSuccess: () => toast.success("Password changed successfully"),
		onError: (err) => toast.error(`Password change failed: ${err.message}`),
	});
}

// ── Health / About ───────────────────────────────────────

interface HealthInfo {
	status: string;
	version: string;
	commit: string;
}

export function useHealth() {
	return useQuery<HealthInfo>({
		queryKey: ["health"],
		queryFn: () => fetchJson("/api/dk/health"),
		staleTime: 60_000,
	});
}

// ── Global Enrollment Token ─────────────────────────────

interface TokenResult {
	token: string;
}

export function useEnrollmentToken() {
	return useQuery<TokenResult>({
		queryKey: ["enrollment-token"],
		queryFn: () =>
			fetchJson("/api/dk/enrollment-token", {
				headers: authHeaders(),
			}),
	});
}

export function useRegenerateEnrollmentToken() {
	const qc = useQueryClient();
	return useMutation<TokenResult, Error>({
		mutationFn: () =>
			fetchJson("/api/dk/enrollment-token/regenerate", {
				method: "POST",
				headers: authHeaders(),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["enrollment-token"] });
			toast.success("Enrollment token regenerated");
		},
		onError: (err) => toast.error(`Failed to regenerate token: ${err.message}`),
	});
}

// ── Blackout Windows ──────────────────────────────────────

export function useBlackoutWindows(enabled = true, refetchInterval?: number) {
	return useQuery<BlackoutWindowRecord[]>({
		queryKey: ["blackout-windows"],
		queryFn: () => fetchJson("/api/dk/blackout-windows", { headers: authHeaders() }),
		enabled,
		refetchInterval,
	});
}

export function useCreateBlackoutWindow() {
	const qc = useQueryClient();
	return useMutation<{ id: string }, Error, Record<string, unknown>>({
		mutationFn: (input) =>
			fetchJson("/api/dk/blackout-windows", {
				method: "POST",
				headers: authHeaders(true),
				body: JSON.stringify(input),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["blackout-windows"] });
			toast.success("Blackout window created");
		},
		onError: (err) => toast.error(`Create failed: ${err.message}`),
	});
}

export async function createAgentMuteWindow(serverID: string, serverName: string) {
	const start = new Date();
	const end = new Date(start.getTime() + 10 * 60 * 1000);
	await fetchJson("/api/dk/blackout-windows", {
		method: "POST",
		headers: authHeaders(true),
		body: JSON.stringify({
			name: `Agent update · ${serverName}`,
			start_time: start.toISOString(),
			end_time: end.toISOString(),
			duration_minutes: 10,
			server_ids: [serverID],
			enabled: true,
		}),
	});
}

export function useUpdateBlackoutWindow() {
	const qc = useQueryClient();
	return useMutation<{ status: string }, Error, { id: string; fields: Record<string, unknown> }>({
		mutationFn: ({ id, fields }) =>
			fetchJson(`/api/dk/blackout-windows/${id}`, {
				method: "PUT",
				headers: authHeaders(true),
				body: JSON.stringify(fields),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["blackout-windows"] });
			toast.success("Blackout window updated");
		},
		onError: (err) => toast.error(`Update failed: ${err.message}`),
	});
}

export function useDeleteBlackoutWindow() {
	const qc = useQueryClient();
	return useMutation<{ status: string }, Error, string>({
		mutationFn: (id) =>
			fetchJson(`/api/dk/blackout-windows/${id}`, {
				method: "DELETE",
				headers: authHeaders(),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["blackout-windows"] });
			toast.success("Blackout window deleted");
		},
		onError: (err) => toast.error(`Delete failed: ${err.message}`),
	});
}

// ── Retention Settings ────────────────────────────────────

export type RetentionSettings = Record<string, string>;

export function useRetentionSettings() {
	return useQuery<RetentionSettings>({
		queryKey: ["retention-settings"],
		queryFn: () => fetchJson("/api/dk/settings/retention", { headers: authHeaders() }),
	});
}

export function useUpdateRetention() {
	const qc = useQueryClient();
	return useMutation<{ status: string }, Error, RetentionSettings>({
		mutationFn: (input) =>
			fetchJson("/api/dk/settings/retention", {
				method: "PUT",
				headers: authHeaders(true),
				body: JSON.stringify(input),
			}),
		onSuccess: () => {
			void qc.invalidateQueries({ queryKey: ["retention-settings"] });
			toast.success("Retention settings saved");
		},
		onError: (err) => toast.error(`Save failed: ${err.message}`),
	});
}

// ── Self-Update System ───────────────────────────────────

export interface UpdateCheckResult {
	available: boolean;
	current: string;
	latest?: string;
	changelog?: string;
	published_at?: string;
	assets?: { name: string; size: number; url: string }[];
}

export function useUpdateCheck() {
	return useMutation<UpdateCheckResult, Error>({
		mutationFn: () =>
			fetchJson("/api/dk/system/update/check", {
				headers: authHeaders(),
			}),
	});
}

export function useLatestRelease() {
	return useQuery<UpdateCheckResult, Error>({
		queryKey: ["latest-release"],
		queryFn: () =>
			fetchJson("/api/dk/system/update/check", {
				headers: authHeaders(),
			}),
		staleTime: 5 * 60_000,
		retry: false,
	});
}

export function useSystemVersion() {
	return useQuery<{ version: string }>({
		queryKey: ["system-version"],
		queryFn: () => fetchJson("/api/dk/system/version"),
		staleTime: 60_000,
	});
}

// ── Agent Update (SSE) ──────────────────────────────────

export interface AgentUpdatePlan {
	source: string;
	from_version: string;
	to_version: string;
	available: boolean;
	agent_runtime: string;
}

export type AgentUpdateStep =
	| "idle"
	| "resolved"
	| "fallback"
	| "downloading"
	| "uploading"
	| "done"
	| "error";

export interface AgentUpdateState {
	step: AgentUpdateStep;
	source: string;
	fromVersion: string;
	toVersion: string;
	bytes: number;
	chunkBytes: number;
	error: string;
	upToDate: boolean;
	completedAt: number;
	failedAtStep?: AgentUpdateStep;
}

const emptyAgentUpdate: AgentUpdateState = {
	step: "idle",
	source: "",
	fromVersion: "",
	toVersion: "",
	bytes: 0,
	chunkBytes: 0,
	error: "",
	upToDate: false,
	completedAt: 0,
};

export function useAgentUpdatePlan(serverId: string | undefined, enabled = true) {
	return useQuery<AgentUpdatePlan, Error>({
		queryKey: ["agent-update-plan", serverId],
		queryFn: () => fetchJson(`/api/dk/system/update/agent/${serverId}`, { headers: authHeaders() }),
		enabled: enabled && !!serverId,
		retry: false,
	});
}

function applyAgentUpdateEvent(
	current: AgentUpdateState,
	event: string,
	data: Record<string, unknown>,
): AgentUpdateState {
	const next: AgentUpdateState = { ...current };
	if (typeof data.source === "string") next.source = data.source;
	if (typeof data.from_version === "string") next.fromVersion = data.from_version;
	if (typeof data.to_version === "string") next.toVersion = data.to_version;
	if (typeof data.bytes === "number") next.bytes = data.bytes;
	if (typeof data.chunk_bytes === "number") next.chunkBytes = data.chunk_bytes;

	if (event === "error") {
		next.failedAtStep = current.step;
		next.step = "error";
		next.error = typeof data.message === "string" ? data.message : "Agent update failed";
		return next;
	}
	if (event === "complete") {
		next.step = "done";
		next.completedAt = Date.now();
		return next;
	}
	if (typeof data.step === "string") next.step = data.step as AgentUpdateStep;
	return next;
}

export async function streamAgentUpdate(
	serverId: string,
	onState: (state: AgentUpdateState) => void,
	signal?: AbortSignal,
): Promise<void> {
	const token = getAccessToken();
	const res = await fetch(`/api/dk/system/update/agent/${serverId}`, {
		method: "POST",
		headers: token ? { Authorization: token } : {},
		signal,
	});

	if (!res.ok) {
		const body = await res.json().catch(() => ({ error: res.statusText }));
		throw new Error(body.error || body.message || res.statusText);
	}

	const contentType = res.headers.get("content-type") || "";
	if (!contentType.includes("text/event-stream")) {
		const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
		onState({
			...emptyAgentUpdate,
			step: "done",
			upToDate: true,
			source: typeof body.source === "string" ? body.source : "",
			fromVersion: typeof body.from_version === "string" ? body.from_version : "",
			toVersion: typeof body.to_version === "string" ? body.to_version : "",
		});
		return;
	}

	const reader = res.body?.getReader();
	if (!reader) {
		throw new Error("Agent update stream unavailable");
	}

	const onAbort = () => {
		void reader.cancel().catch(() => {});
	};
	signal?.addEventListener("abort", onAbort, { once: true });

	try {
		const decoder = new TextDecoder();
		let buffer = "";
		let current = emptyAgentUpdate;
		let receivedTerminal = false;

		for (;;) {
			if (signal?.aborted) {
				throw new DOMException("Aborted", "AbortError");
			}
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			const blocks = buffer.split("\n\n");
			buffer = blocks.pop() ?? "";
			for (const block of blocks) {
				let event = "";
				let data: Record<string, unknown> = {};
				for (const line of block.split("\n")) {
					if (line.startsWith("event: ")) {
						event = line.slice(7).trim();
					} else if (line.startsWith("data: ")) {
						try {
							data = JSON.parse(line.slice(6)) as Record<string, unknown>;
						} catch {
							data = {};
						}
					}
				}
				if (!event) continue;
				current = applyAgentUpdateEvent(current, event, data);
				onState(current);
				if (event === "complete") {
					receivedTerminal = true;
				}
				if (event === "error") {
					receivedTerminal = true;
					return;
				}
			}
		}

		if (!receivedTerminal) {
			throw new Error("Agent update stream ended before completion");
		}
	} finally {
		signal?.removeEventListener("abort", onAbort);
	}
}

export function useAgentUpdate() {
	const qc = useQueryClient();
	const [state, setState] = useState<AgentUpdateState>(emptyAgentUpdate);
	const abortRef = useRef<AbortController | null>(null);
	const reset = useCallback(() => setState(emptyAgentUpdate), []);
	const abort = useCallback(() => {
		abortRef.current?.abort();
		abortRef.current = null;
	}, []);
	useEffect(() => () => abort(), [abort]);
	const mutation = useMutation<void, Error, string>({
		mutationFn: (serverId) => {
			abortRef.current?.abort();
			const controller = new AbortController();
			abortRef.current = controller;
			return streamAgentUpdate(serverId, setState, controller.signal);
		},
		onSuccess: () => {
			abortRef.current = null;
			void qc.invalidateQueries({ queryKey: ["servers"] });
			void qc.invalidateQueries({ queryKey: ["agent-versions"] });
			void qc.invalidateQueries({ queryKey: ["agent-update-plan"] });
		},
		onError: (err) => {
			abortRef.current = null;
			if (err.name === "AbortError") {
				setState(emptyAgentUpdate);
				return;
			}
			setState((current) => ({
				...current,
				failedAtStep: current.failedAtStep ?? current.step,
				step: "error",
				error: err.message,
			}));
			toast.error(`Agent update failed: ${err.message}`);
		},
	});
	return { ...mutation, state, reset, abort };
}

export interface AgentVersionPlan {
	serverID: string;
	name: string;
	platform: string;
	fromVersion: string;
	toVersion: string;
	source: string;
	available: boolean;
	error: string;
	lastSeen?: string;
}

export function useAgentVersions(servers: ServerRecord[], enabled = true) {
	const serverKey = servers.map((server) => `${server.id}:${server.agent_version}`).join(",");
	return useQuery<AgentVersionPlan[], Error>({
		queryKey: ["agent-versions", serverKey],
		queryFn: async () =>
			Promise.all(
				servers.map(async (server) => {
					const base: AgentVersionPlan = {
						serverID: server.id,
						name: server.name,
						platform: `${server.os || "linux"}/${server.arch || "amd64"}`,
						fromVersion: server.agent_version,
						toVersion: "",
						source: "",
						available: false,
						error: "",
						lastSeen: server.last_seen,
					};
					try {
						const plan = await fetchJson<AgentUpdatePlan>(
							`/api/dk/system/update/agent/${server.id}`,
							{ headers: authHeaders() },
						);
						return {
							...base,
							fromVersion: plan.from_version || base.fromVersion,
							toVersion: plan.to_version,
							source: plan.source,
							available: plan.available,
						};
					} catch (err) {
						return { ...base, error: (err as Error).message };
					}
				}),
			),
		enabled: enabled && servers.length > 0,
		retry: false,
	});
}
