import { useQueries, useQuery } from "@tanstack/react-query";
import { getAccessToken } from "@/lib/api";

// ── Types ────────────────────────────────────────

export type CascadeEntityType = "container" | "volume" | "server";

export interface ResourceCount {
	deletable: number;
	protected: number;
}

export interface ResourceCountWithItems extends ResourceCount {
	items: ResourceItem[];
}

export interface ResourceItem {
	id: string;
	name: string;
	eligible: boolean;
	reason: string;
}

export interface CascadeEntity {
	id: string;
	name: string;
	type: string;
}

export interface ContainerCascadePreview {
	entity: CascadeEntity;
	impact: {
		alert_rules: ResourceCount;
		volumes: ResourceCountWithItems;
		notification_logs: ResourceCount;
		backup_policies: ResourceCount;
		terminal_sessions: ResourceCount;
		metrics_records: ResourceCount;
	};
}

export interface VolumeCascadePreview {
	entity: CascadeEntity;
	impact: {
		backup_policies: ResourceCount;
		backup_records: ResourceCount;
	};
	in_use_by: string[];
}

export interface ServerCascadePreview {
	entity: CascadeEntity;
	impact: {
		containers: ResourceCount;
		volumes: ResourceCount;
		images: ResourceCount;
		networks: ResourceCount;
		compose_stacks: ResourceCount;
		host_apps: ResourceCount;
		host_processes: ResourceCount;
		connectivity_samples: ResourceCount;
		proxy_instances: ResourceCount;
		proxy_routes: ResourceCount;
		health_checks: ResourceCount;
		alert_rules: ResourceCount;
		backup_policies: ResourceCount;
		backup_records: ResourceCount;
		notification_logs: ResourceCount;
		terminal_sessions: ResourceCount;
		traefik_routes: ResourceCount;
		metrics_records: ResourceCount;
	};
}

export type CascadePreviewData =
	| ContainerCascadePreview
	| VolumeCascadePreview
	| ServerCascadePreview;

// ── Helpers ────────────────────────────────────────

function authHeaders(): Record<string, string> {
	const token = getAccessToken();
	const h: Record<string, string> = {};
	if (token) h["Authorization"] = token;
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

const PREVIEW_ENDPOINTS: Record<CascadeEntityType, string> = {
	container: "/api/dk/containers",
	volume: "/api/dk/volumes",
	server: "/api/dk/servers",
};

// ── Hook ────────────────────────────────────────

type PreviewMap = {
	container: ContainerCascadePreview;
	volume: VolumeCascadePreview;
	server: ServerCascadePreview;
};

export function useCascadePreview<T extends CascadeEntityType>(entityType: T, entityId: string) {
	return useQuery<PreviewMap[T]>({
		queryKey: ["cascade-preview", entityType, entityId],
		queryFn: () =>
			fetchJson<PreviewMap[T]>(`${PREVIEW_ENDPOINTS[entityType]}/${entityId}/cascade-preview`, {
				headers: authHeaders(),
			}),
		enabled: !!entityId,
	});
}

function addCount(a: ResourceCount, b: ResourceCount): ResourceCount {
	return {
		deletable: a.deletable + b.deletable,
		protected: a.protected + b.protected,
	};
}

export function aggregateContainerCascadePreviews(
	previews: ContainerCascadePreview[],
): ContainerCascadePreview {
	const volumeMap = new Map<string, ResourceItem>();
	const impact: ContainerCascadePreview["impact"] = {
		alert_rules: { deletable: 0, protected: 0 },
		volumes: { deletable: 0, protected: 0, items: [] },
		notification_logs: { deletable: 0, protected: 0 },
		backup_policies: { deletable: 0, protected: 0 },
		terminal_sessions: { deletable: 0, protected: 0 },
		metrics_records: { deletable: 0, protected: 0 },
	};

	for (const p of previews) {
		impact.alert_rules = addCount(impact.alert_rules, p.impact.alert_rules);
		impact.notification_logs = addCount(impact.notification_logs, p.impact.notification_logs);
		impact.backup_policies = addCount(impact.backup_policies, p.impact.backup_policies);
		impact.terminal_sessions = addCount(impact.terminal_sessions, p.impact.terminal_sessions);
		impact.metrics_records = addCount(impact.metrics_records, p.impact.metrics_records);
		for (const item of p.impact.volumes?.items ?? []) {
			if (!volumeMap.has(item.id)) {
				volumeMap.set(item.id, item);
			}
		}
	}

	const items = [...volumeMap.values()];
	impact.volumes = {
		items,
		deletable: items.filter((v) => v.eligible).length,
		protected: items.filter((v) => !v.eligible).length,
	};

	return {
		entity: {
			id: previews.map((p) => p.entity.id).join(","),
			name: `${previews.length} containers`,
			type: "container",
		},
		impact,
	};
}

export function useContainerCascadePreviews(entityIds: string[], enabled = true) {
	const results = useQueries({
		queries: entityIds.map((id) => ({
			queryKey: ["cascade-preview", "container", id],
			queryFn: () =>
				fetchJson<ContainerCascadePreview>(`/api/dk/containers/${id}/cascade-preview`, {
					headers: authHeaders(),
				}),
			enabled: enabled && !!id,
		})),
	});

	const isLoading = results.some((r) => r.isLoading);
	const isError = results.some((r) => r.isError);
	const loaded = results.map((r) => r.data).filter((d): d is ContainerCascadePreview => !!d);
	const data =
		enabled && !isLoading && !isError && loaded.length === entityIds.length && entityIds.length > 0
			? aggregateContainerCascadePreviews(loaded)
			: undefined;

	function refetch() {
		for (const r of results) {
			if (r.isError) void r.refetch();
		}
	}

	return { data, isLoading, isError, refetch };
}
