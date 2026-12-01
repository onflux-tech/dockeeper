import { CircleCheck, CircleDashed, CircleX, Download, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
	const status = statusConfig[server.status] ?? statusConfig.pending;
	const StatusIcon = status.icon;
	const tags = serverTags(server);
	const cleanTarget = stripVersionPrefix(agentTargetVersion);
	const isOffline = server.status === "offline";
	const lastSeenClock = isOffline ? clockTime(server.last_seen) : "";

	return (
		<div className="flex flex-wrap items-center justify-between gap-3">
			<div className="flex min-w-0 flex-1 flex-col gap-1.5">
				<div className="flex flex-wrap items-center gap-2.5">
					<ServerSwitcher server={server} />
					<Badge
						variant={status.variant}
						className="h-[24px] gap-1.5 rounded-[6px] px-2 text-[12px] leading-[normal] font-medium"
					>
						<StatusIcon className="size-3" aria-hidden />
						{status.label}
					</Badge>
					{lastSeenClock ? (
						<span className="text-[12px] leading-[normal] text-subtle">
							last seen {lastSeenClock} · {relativeTime(server.last_seen)}
						</span>
					) : null}
					{tags.map((tag) => (
						<span
							key={tag}
							className="inline-flex h-[22px] items-center rounded-[6px] border border-border px-2 text-[12px] leading-[normal] text-muted-foreground"
						>
							{tag}
						</span>
					))}
				</div>
				<p className="font-mono text-[12px] leading-[normal] break-words text-subtle sm:whitespace-nowrap">
					{serverSpecs(server)}
				</p>
			</div>

			<div className="flex shrink-0 flex-wrap items-center gap-2">
				{canManageSettings && cleanTarget ? (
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
