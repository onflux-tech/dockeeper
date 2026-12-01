import {
	CircleCheck,
	CircleDashed,
	CircleX,
	Download,
	LoaderCircle,
	RefreshCw,
	TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useServerAgentUpdateState } from "@/hooks/use-agent-update-tracker";
import { useHasCapability } from "@/hooks/use-permissions";
import { serverTags } from "@/lib/fleet";
import { relativeTime } from "@/lib/format";
import type { ServerRecord } from "@/types/pocketbase";
import { ServerActionsMenu } from "./server-actions-menu";
import { ServerNewMenu } from "./server-new-menu";
import { ServerSwitcher } from "./server-switcher";

const statusConfig = {
	online: { icon: CircleCheck, label: "Online", variant: "online" },
	offline: { icon: CircleX, label: "Offline", variant: "offline" },
	error: { icon: TriangleAlert, label: "Error", variant: "destructive" },
	pending: { icon: CircleDashed, label: "Pending", variant: "secondary" },
} as const;

function stripVersionPrefix(version: string | undefined): string {
	return (version ?? "").trim().replace(/^v/i, "");
}

function clockTime(value: string | undefined): string {
	if (!value) return "";
	const normalized = value.includes(" ") ? value.replace(" ", "T") : value;
	const date = new Date(normalized);
	if (Number.isNaN(date.getTime())) return "";
	const hours = String(date.getHours()).padStart(2, "0");
	const minutes = String(date.getMinutes()).padStart(2, "0");
	return `${hours}:${minutes}`;
}

function runtimeLabel(server: ServerRecord): string {
	if (server.orchestrator === "docker") return `Docker ${server.docker_version}`.trim();
	if (server.orchestrator === "podman") return `Podman ${server.docker_version}`.trim();
	if (server.orchestrator === "kubernetes") return "Kubernetes";
	return "Host only";
}

function serverSpecs(server: ServerRecord): string {
	const agentVersion = stripVersionPrefix(server.agent_version);
	const parts = [
		`${server.os || "linux"}/${server.arch || "amd64"}`,
		runtimeLabel(server),
		agentVersion ? `agent ${agentVersion}` : "",
		server.ip_address,
		`up ${Math.floor((server.uptime_seconds || 0) / 86_400)}d`,
	];
	return parts.filter(Boolean).join(" · ");
}

interface ServerHeaderProps {
	server: ServerRecord;
	agentTargetVersion?: string;
	onUpdateAgent?: () => void;
}

export function ServerHeader({ server, agentTargetVersion, onUpdateAgent }: ServerHeaderProps) {
	const canManageSettings = useHasCapability("settings.manage");
	const activeUpdate = useServerAgentUpdateState(server.id);
	const status = statusConfig[server.status] ?? statusConfig.pending;
	const StatusIcon = status.icon;
	const tags = serverTags(server);
	const cleanTarget = stripVersionPrefix(agentTargetVersion);
	const isOffline = server.status === "offline";
	const lastSeenClock = isOffline ? clockTime(server.last_seen) : "";
	const isRestarting = activeUpdate?.phase === "restarting";
	const isUpdating = activeUpdate?.phase === "updating";
	const cleanFrom = stripVersionPrefix(activeUpdate?.fromVersion);
	const cleanTo = stripVersionPrefix(activeUpdate?.toVersion);

	return (
		<div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
			<div className="flex min-w-0 flex-1 flex-col gap-1.5">
				<div className="flex flex-wrap items-center gap-2.5">
					<ServerSwitcher server={server} />
					{isUpdating ? (
						<Badge className="h-[24px] gap-1.5 rounded-[6px] border-0 bg-info/12 px-2 text-[12px] leading-[normal] font-medium text-info">
							<RefreshCw className="size-3" aria-hidden />
							Updating agent
						</Badge>
					) : isRestarting ? (
						<Badge className="h-[24px] gap-1.5 rounded-[6px] border-0 bg-warning/12 px-2 text-[12px] leading-[normal] font-medium text-warning">
							<TriangleAlert className="size-3" aria-hidden />
							Restarting
						</Badge>
					) : (
						<Badge
							variant={status.variant}
							className="h-[24px] gap-1.5 rounded-[6px] px-2 text-[12px] leading-[normal] font-medium"
						>
							<StatusIcon className="size-3" aria-hidden />
							{status.label}
						</Badge>
					)}
					{isUpdating && cleanFrom && cleanTo ? (
						<span className="inline-flex items-center gap-1.5 font-mono text-[12px] leading-[normal] text-subtle">
							<LoaderCircle className="size-[13px] animate-spin" aria-hidden />
							{cleanFrom} → {cleanTo}
						</span>
					) : isRestarting ? (
						<span className="text-[12px] leading-[normal] text-subtle">
							actions pause until it&apos;s back
						</span>
					) : lastSeenClock ? (
						<span className="text-[12px] leading-[normal] text-subtle">
							last seen {lastSeenClock} · {relativeTime(server.last_seen)}
						</span>
					) : null}
					{tags.map((tag) => (
						<span
							key={tag}
							className="inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-[6px] border border-border px-2 text-[12px] leading-[normal] text-muted-foreground"
						>
							{tag}
						</span>
					))}
				</div>
				<p className="font-mono text-[12px] leading-[normal] break-words text-subtle md:whitespace-nowrap">
					{serverSpecs(server)}
				</p>
			</div>

			<div className="flex shrink-0 flex-wrap items-center gap-2">
				{canManageSettings && cleanTarget && !isUpdating && !isRestarting ? (
					isOffline ? (
						<Tooltip>
							<TooltipTrigger asChild>
								<span className="inline-flex">
									<Button
										variant="secondary"
										disabled
										className="h-9 gap-2 px-3.5 has-[>svg]:px-3.5"
									>
										<Download className="size-4" aria-hidden />
										Update agent to {cleanTarget}
									</Button>
								</span>
							</TooltipTrigger>
							<TooltipContent>Server is offline</TooltipContent>
						</Tooltip>
					) : (
						<Button
							variant="secondary"
							className="h-9 gap-2 px-3.5 has-[>svg]:px-3.5"
							onClick={onUpdateAgent}
						>
							<Download className="size-4" aria-hidden />
							Update agent to {cleanTarget}
						</Button>
					)
				) : null}
				<ServerNewMenu server={server} />
				<ServerActionsMenu server={server} />
			</div>
		</div>
	);
}
