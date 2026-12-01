import { useState } from "react";
import {
	Archive,
	Bell,
	Box,
	Download,
	FileCode,
	HardDrive,
	HeartPulse,
	Lock,
	Network,
	Plus,
} from "lucide-react";
import { useNavigate } from "react-router";
import { RuleDialog } from "@/components/alerts/rule-dialog";
import { PolicyDialog } from "@/components/backups/policy-dialog";
import { PullDialog } from "@/components/images/pull-dialog";
import { CreateNetworkDialog } from "@/components/networks/create-network-dialog";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CreateVolumeDialog } from "@/components/volumes/create-volume-dialog";
import { useCollection } from "@/hooks/use-collection";
import { useNotificationChannels } from "@/hooks/use-notifications";
import { useCapabilities, useIsSuperuser } from "@/hooks/use-permissions";
import { eqFilter } from "@/lib/pocketbase-filters";
import { HealthCheckDialog } from "@/components/health-checks/health-check-dialog";
import type {
	ContainerRecord,
	HostAppRecord,
	NotificationChannelRecord,
	ServerRecord,
	VolumeRecord,
} from "@/types/pocketbase";

type DialogKey = "volume" | "network" | "pull" | "policy" | "health" | "rule";

interface MenuItem {
	key: string;
	label: string;
	sub: string;
	icon: typeof Box;
	capability: string;
	action: () => void;
}

interface ServerNewMenuProps {
	server: ServerRecord;
}

export function ServerNewMenu({ server }: ServerNewMenuProps) {
	const navigate = useNavigate();
	const [dialog, setDialog] = useState<DialogKey | null>(null);
	const capabilities = useCapabilities();
	const isSuperuser = useIsSuperuser();

	const loadPolicyInputs = dialog === "policy" || dialog === "rule";

	const { data: volumesResult } = useCollection("volumes", {
		perPage: 500,
		filter: eqFilter("server", server.id),
		enabled: loadPolicyInputs,
	});
	const { data: hostAppsResult } = useCollection("host_apps", {
		perPage: 500,
		filter: eqFilter("server", server.id),
		enabled: loadPolicyInputs,
	});
	const { data: containersResult } = useCollection("containers", {
		perPage: 500,
		filter: eqFilter("server", server.id),
		enabled: dialog === "rule",
	});
	const { data: channels } = useNotificationChannels(
		dialog === "rule" &&
			(isSuperuser ||
				capabilities.includes("notifications.view") ||
				capabilities.includes("alerts.manage")),
	);

	const volumes = (volumesResult?.items ?? []) as VolumeRecord[];
	const hostApps = (hostAppsResult?.items ?? []) as HostAppRecord[];
	const containers = (containersResult?.items ?? []) as ContainerRecord[];
	const notificationChannels = channels ?? ([] as NotificationChannelRecord[]);

	const allowed = (capability: string) => isSuperuser || capabilities.includes(capability);

	const groups: { label: string; items: MenuItem[] }[] = [
		{
			label: "WORKLOADS",
			items: [
				{
					key: "container",
					label: "Container",
					sub: "Run an image with ports, volumes and env",
					icon: Box,
					capability: "containers.manage",
					action: () => navigate(`/containers/create?server=${server.id}`),
				},
				{
					key: "compose",
					label: "Compose stack",
					sub: "Paste a file or import one from this host",
					icon: FileCode,
					capability: "compose.manage",
					action: () => navigate(`/compose/create?server=${server.id}`),
				},
			],
		},
		{
			label: "RESOURCES",
			items: [
				{
					key: "volume",
					label: "Volume",
					sub: `Named volume on ${server.name}`,
					icon: HardDrive,
					capability: "volumes.manage",
					action: () => setDialog("volume"),
				},
				{
					key: "network",
					label: "Network",
					sub: "Bridge or overlay, with subnet",
					icon: Network,
					capability: "networks.manage",
					action: () => setDialog("network"),
				},
				{
					key: "pull",
					label: "Pull image",
					sub: "Docker Hub or a registry saved in Settings",
					icon: Download,
					capability: "images.manage",
					action: () => setDialog("pull"),
				},
			],
		},
		{
			label: "PROTECTION",
			items: [
				{
					key: "policy",
					label: "Backup policy",
					sub: "Volume or host app to S3",
					icon: Archive,
					capability: "backups.manage",
					action: () => setDialog("policy"),
				},
				{
					key: "health",
					label: "Health check",
					sub: "HTTP, TCP or process",
					icon: HeartPulse,
					capability: "health.manage",
					action: () => setDialog("health"),
				},
				{
					key: "rule",
					label: "Alert rule",
					sub: "Metric or event on this server",
					icon: Bell,
					capability: "alerts.manage",
					action: () => setDialog("rule"),
				},
			],
		},
	];

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button className="h-9 gap-2 px-3.5 has-[>svg]:px-3.5">
						<Plus className="size-4" />
						New
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-[340px] p-1.5">
					{groups.map((group) => (
						<DropdownMenuGroup key={group.label}>
							<DropdownMenuLabel className="px-2.5 py-2 font-mono text-[11px] tracking-[0.8px] text-subtle">
								{group.label}
							</DropdownMenuLabel>
							{group.items.map((item) => {
								const Icon = item.icon;
								const enabled = allowed(item.capability);
								return (
									<DropdownMenuItem
										key={item.key}
										disabled={!enabled}
										onSelect={item.action}
										className="h-[44px] items-center gap-2.5 px-2.5"
									>
										<span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-border bg-secondary">
											<Icon className="size-3.5 text-muted-foreground" />
										</span>
										<span className="flex min-w-0 flex-1 flex-col gap-0.5">
											<span className="text-[13px] leading-normal font-medium">{item.label}</span>
											<span className="text-[11px] leading-normal text-subtle">{item.sub}</span>
										</span>
										{enabled ? null : (
											<span className="flex items-center gap-1 font-mono text-[11px] text-subtle">
												<Lock className="size-3" aria-hidden />
												{item.capability}
											</span>
										)}
									</DropdownMenuItem>
								);
							})}
						</DropdownMenuGroup>
					))}
				</DropdownMenuContent>
			</DropdownMenu>

			{dialog === "volume" ? (
				<CreateVolumeDialog
					open
					onOpenChange={(open) => setDialog(open ? "volume" : null)}
					serverID={server.id}
				/>
			) : null}
			{dialog === "network" ? (
				<CreateNetworkDialog
					open
					onOpenChange={(open) => setDialog(open ? "network" : null)}
					serverID={server.id}
				/>
			) : null}
			{dialog === "pull" ? (
				<PullDialog
					open
					onOpenChange={(open) => setDialog(open ? "pull" : null)}
					serverID={server.id}
				/>
			) : null}
			{dialog === "policy" ? (
				<PolicyDialog
					open
					onOpenChange={(open) => setDialog(open ? "policy" : null)}
					serverID={server.id}
					volumes={volumes}
					hostApps={hostApps}
				/>
			) : null}
			{dialog === "health" ? (
				<HealthCheckDialog
					open
					onOpenChange={(open) => setDialog(open ? "health" : null)}
					serverID={server.id}
				/>
			) : null}
			{dialog === "rule" ? (
				<RuleDialog
					open
					onOpenChange={(open) => setDialog(open ? "rule" : null)}
					servers={[server]}
					containers={containers}
					hostApps={hostApps}
					channels={notificationChannels}
					defaultServerId={server.id}
				/>
			) : null}
		</>
	);
}
