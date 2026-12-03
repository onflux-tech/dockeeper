import { useMemo, useState } from "react";
import { HealthCheckDialog } from "@/components/health-checks/health-check-dialog";
import { useConnectivityHistory } from "@/hooks/use-connectivity-history";
import { useHasCapability } from "@/hooks/use-permissions";
import { buildRouteRows, type ResolvedUpstream, type RouteRow } from "@/lib/proxy-routes";
import type {
	ServerContainer,
	HealthCheckRecord,
	HostAppRecord,
	ProxyInstanceRecord,
	ProxyRouteRecord,
	ServerRecord,
} from "@/types/pocketbase";
import { ConnectivityStrip } from "./connectivity-strip";
import { NetworkRail, type PortsState } from "./network-rail";
import { ProxyRouteDialog } from "./proxy-route-dialog";
import { ProxyRoutesPanel } from "./proxy-routes-panel";
import { NetworkProxyTabState } from "./server-tab-states";

interface NetworkProxyTabProps {
	server: ServerRecord | undefined;
	serverId: string;
	pending: boolean;
	isOffline: boolean;
	instances: ProxyInstanceRecord[];
	instancesFailed: boolean;
	routes: ProxyRouteRecord[];
	totalRoutes: number;
	routesFailed: boolean;
	containers: ServerContainer[];
	hostApps: HostAppRecord[];
	checks: HealthCheckRecord[];
	known: { containers: boolean; hostApps: boolean; checks: boolean };
	portsState: PortsState;
	onRetry: () => void;
}

interface Selection {
	key: string;
	trigger: HTMLElement | null;
}

interface CheckForm {
	target: ResolvedUpstream;
	trigger: HTMLElement | null;
}

function checkTargetKey(target: ResolvedUpstream): string {
	if (target.kind === "container") return `container:${target.container?.id ?? ""}`;
	return `host_app:${target.hostApp?.source ?? ""}:${target.hostApp?.name ?? ""}`;
}

function routeButtonFinder(trigger: HTMLElement | null): () => HTMLElement | null {
	return () => {
		if (!trigger || trigger.isConnected) return trigger;
		const key = trigger.dataset.routeKey;
		const buttons = document.querySelectorAll<HTMLElement>("[data-route-key]");
		return (
			Array.from(buttons).find((button) => button.dataset.routeKey === key) ??
			document.querySelector<HTMLElement>('[aria-label="Filter by host or upstream"]')
		);
	};
}

export function NetworkProxyTab({
	server,
	serverId,
	pending,
	isOffline,
	instances,
	instancesFailed,
	routes,
	totalRoutes,
	routesFailed,
	containers,
	hostApps,
	checks,
	known,
	portsState,
	onRetry,
}: NetworkProxyTabProps) {
	const canViewChecks = useHasCapability("health.view");
	const canManageChecks = useHasCapability("health.manage");
	const history = useConnectivityHistory(serverId, !pending && !isOffline);
	const [selection, setSelection] = useState<Selection | null>(null);
	const [snapshot, setSnapshot] = useState<RouteRow | undefined>(undefined);
	const [checkForm, setCheckForm] = useState<CheckForm | null>(null);

	const rows = useMemo(
		() => buildRouteRows({ routes, instances, containers, hostApps, checks, known }),
		[routes, instances, containers, hostApps, checks, known],
	);

	const liveRow = selection ? rows.find((row) => row.key === selection.key) : undefined;
	if (liveRow && liveRow !== snapshot) setSnapshot(liveRow);
	const displayed = selection ? (liveRow ?? snapshot) : undefined;

	const hasRows = instances.length > 0 || routes.length > 0;
	const failed = instancesFailed || routesFailed;

	function closeRoute() {
		setSelection(null);
		setSnapshot(undefined);
	}

	function addCheck(target: ResolvedUpstream, trigger: HTMLElement | null) {
		closeRoute();
		setCheckForm({ target, trigger });
	}

	const strip =
		server && !isOffline ? (
			<ConnectivityStrip
				server={server}
				samples={history.data ?? []}
				checks={checks}
				checksKnown={known.checks}
			/>
		) : null;

	function body() {
		if (pending) return <NetworkProxyTabState variant="loading" />;

		if (failed && !hasRows) return <NetworkProxyTabState variant="error" onRetry={onRetry} />;

		if (isOffline) {
			return (
				<NetworkProxyTabState
					variant="offline"
					server={server}
					routes={routes}
					totalRoutes={totalRoutes}
				/>
			);
		}

		if (!hasRows) return <NetworkProxyTabState variant="empty" />;

		return (
			<ProxyRoutesPanel
				rows={rows}
				instances={instances}
				totalRoutes={Math.max(totalRoutes, routes.length)}
				serverId={serverId}
				canManageChecks={canManageChecks}
				routesFailed={routesFailed}
				partialError={failed}
				onRetry={onRetry}
				onSelectRoute={(key, trigger) => setSelection({ key, trigger })}
				onAddCheck={addCheck}
			/>
		);
	}

	const checkTarget = checkForm?.target;

	return (
		<>
			<div className="flex flex-col gap-5">
				{pending ? null : strip}
				<div className="flex flex-col gap-5 xl:flex-row xl:items-start">
					<div className="min-w-0 flex-1">{body()}</div>
					{server && server.orchestrator !== "none" ? (
						<NetworkRail
							serverId={serverId}
							serverName={server.name}
							containers={containers}
							containersKnown={known.containers}
							hostApps={hostApps}
							portsState={portsState}
							isOffline={isOffline}
						/>
					) : null}
				</div>
			</div>
			<ProxyRouteDialog
				row={displayed}
				stale={selection !== null && liveRow === undefined}
				serverId={serverId}
				serverName={server?.name ?? ""}
				canViewChecks={canViewChecks}
				canManageChecks={canManageChecks}
				returnFocusTo={routeButtonFinder(selection?.trigger ?? null)}
				onClose={closeRoute}
				onAddCheck={(target) => addCheck(target, selection?.trigger ?? null)}
			/>
			{checkTarget ? (
				<HealthCheckDialog
					key={checkTargetKey(checkTarget)}
					open
					onOpenChange={(open) => {
						if (!open) setCheckForm(null);
					}}
					returnFocusTo={routeButtonFinder(checkForm?.trigger ?? null)}
					serverID={serverId}
					initialName={`${checkTarget.label} check`}
					initialTargetType={checkTarget.kind === "container" ? "container" : "host_app"}
					initialContainer={checkTarget.container?.id}
					initialAppSource={checkTarget.hostApp?.source}
					initialAppName={checkTarget.hostApp?.name}
					initialPort={checkTarget.targetPort ?? undefined}
				/>
			) : null}
		</>
	);
}
