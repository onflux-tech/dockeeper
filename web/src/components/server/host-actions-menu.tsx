import { useState } from "react";
import { Archive, MoreHorizontal, Play, RotateCw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useCollection } from "@/hooks/use-collection";
import { useTriggerBackup } from "@/hooks/use-backups";
import { useHasCapability } from "@/hooks/use-permissions";
import { useHostAction, type HostAction } from "@/hooks/use-host-actions";
import { cn } from "@/lib/utils";
import type { BackupPolicyRecord, HostAppRecord } from "@/types/pocketbase";

interface HostActionsMenuProps {
	serverID: string;
	app: HostAppRecord;
	serverOnline?: boolean;
	size?: "icon" | "icon-xs";
	iconClassName?: string;
}

const actions: { value: HostAction; label: string; icon: typeof Play; destructive?: boolean }[] = [
	{ value: "start", label: "Start", icon: Play },
	{ value: "stop", label: "Stop", icon: Square, destructive: true },
	{ value: "restart", label: "Restart", icon: RotateCw },
];

export function HostActionsMenu({
	serverID,
	app,
	serverOnline = false,
	size = "icon",
	iconClassName,
}: HostActionsMenuProps) {
	const canManage = useHasCapability("host.apps.manage");
	const canBackup = useHasCapability("backups.manage");
	const mutation = useHostAction();
	const backupMutation = useTriggerBackup();
	const [pending, setPending] = useState<HostAction | null>(null);

	const { data: policiesResult } = useCollection("backup_policies", {
		perPage: 100,
		filter: `server = '${serverID}' && target_type = 'host_app' && app_source = '${app.source}' && app_name = '${app.name}'`,
		enabled: canBackup,
	});
	const backupPolicy = (policiesResult?.items ?? [])[0] as BackupPolicyRecord | undefined;

	const actionSupported = app.source === "systemd" || app.source === "pm2";
	const actionsDisabled = !canManage || !serverOnline || !actionSupported;
	const backupAvailable = canBackup && serverOnline && !!backupPolicy;
	const menuDisabled = actionsDisabled && !backupAvailable;

	const pendingAction = actions.find((action) => action.value === pending);
	const disabledReason =
		!canManage && !canBackup
			? "Missing host.apps.manage"
			: !serverOnline
				? "Server is offline"
				: "Actions available for systemd and PM2 apps";

	const confirm = () => {
		if (!pending) {
			return;
		}
		mutation.mutate({ serverID, source: app.source, name: app.name, action: pending });
		setPending(null);
	};

	if (menuDisabled) {
		return (
			<TooltipProvider>
				<Tooltip>
					<TooltipTrigger asChild>
						<span className="inline-flex">
							<Button
								variant="ghost"
								size={size}
								className={size === "icon" ? "h-8 w-8" : undefined}
								aria-label="Actions"
								disabled
							>
								<MoreHorizontal
									className={cn(size === "icon-xs" ? "size-[15px]" : "h-4 w-4", iconClassName)}
								/>
							</Button>
						</span>
					</TooltipTrigger>
					<TooltipContent>{disabledReason}</TooltipContent>
				</Tooltip>
			</TooltipProvider>
		);
	}

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						variant="ghost"
						size={size}
						className={size === "icon" ? "h-8 w-8" : undefined}
						aria-label="Actions"
					>
						<MoreHorizontal
							className={cn(size === "icon-xs" ? "size-[15px]" : "h-4 w-4", iconClassName)}
						/>
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					<DropdownMenuLabel>{app.name}</DropdownMenuLabel>
					<DropdownMenuSeparator />
					{actions.map((action) => (
						<DropdownMenuItem
							key={action.value}
							className={action.destructive ? "text-destructive focus:text-destructive" : undefined}
							onClick={() => setPending(action.value)}
							disabled={actionsDisabled}
						>
							<action.icon className="mr-2 h-4 w-4" />
							{action.label}
						</DropdownMenuItem>
					))}
					{canBackup && serverOnline ? (
						<>
							<DropdownMenuSeparator />
							<DropdownMenuItem
								onClick={() => backupPolicy && backupMutation.mutate(backupPolicy.id)}
								disabled={!backupPolicy || backupMutation.isPending}
								title={!backupPolicy ? "Create a backup recipe first" : undefined}
							>
								<Archive className="mr-2 h-4 w-4" />
								Back up now
							</DropdownMenuItem>
						</>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>

			<AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{pendingAction
								? `${pendingAction.label.toLowerCase()} ${app.name}?`
								: "Confirm action"}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{pendingAction?.destructive
								? `This will stop ${app.name} on the host. The service may become unavailable until it is started again.`
								: `Run ${pendingAction?.label.toLowerCase()} on ${app.name} (${app.source}).`}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={confirm}
							variant={pendingAction?.destructive ? "destructive" : "default"}
						>
							{pendingAction?.label}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}
