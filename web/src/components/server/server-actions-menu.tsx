import { useState } from "react";
import { Activity, Ellipsis, Pin, Pencil, Terminal, Trash2 } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { CascadeDeleteDialog } from "@/components/cascade-delete-dialog";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePinnedServers } from "@/hooks/use-pinned-servers";
import { useHasCapability } from "@/hooks/use-permissions";
import { useDeleteServer, useInstallScript, useQuickInstallCommand } from "@/hooks/use-servers";
import { maskCommand } from "@/lib/fleet";
import type { ServerRecord } from "@/types/pocketbase";
import { EditServerDialog } from "./edit-server-dialog";

interface ServerActionsMenuProps {
	server: ServerRecord;
}

export function ServerActionsMenu({ server }: ServerActionsMenuProps) {
	const navigate = useNavigate();
	const [menuOpen, setMenuOpen] = useState(false);
	const [editOpen, setEditOpen] = useState(false);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const { pinned, toggle } = usePinnedServers();
	const canManageServers = useHasCapability("servers.manage");
	const canViewEvents = useHasCapability("events.view");
	const installMode: "docker" | "binary" = server.orchestrator === "none" ? "binary" : "docker";
	const usesServerToken = server.status === "pending";
	const { refetch: refetchInstallScript } = useInstallScript(server.id, installMode, false);
	const { refetch: refetchQuickInstall } = useQuickInstallCommand(false);
	const deleteServer = useDeleteServer();
	const isPinned = pinned.includes(server.id);

	async function copyInstallCommand() {
		const res = usesServerToken ? await refetchInstallScript() : await refetchQuickInstall();
		const command = res.data?.command;
		if (!command) {
			toast.error("Could not read the install command");
			return;
		}
		try {
			if (!navigator.clipboard?.writeText) {
				throw new Error("Clipboard unavailable");
			}
			await navigator.clipboard.writeText(command);
			toast.success("Install command copied", {
				description: (
					<code className="font-mono text-[11px] break-all">{maskCommand(command)}</code>
				),
			});
		} catch {
			toast.error("Could not copy the install command");
		}
	}

	async function handleDeleteConfirm() {
		try {
			await deleteServer.mutateAsync(server.id);
			toast.success(`Server "${server.name}" deleted`);
			setDeleteOpen(false);
			navigate("/servers");
		} catch (err) {
			toast.error(err instanceof Error ? err.message : "Failed to delete server");
		}
	}

	return (
		<>
			<DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
				<DropdownMenuTrigger asChild>
					<Button variant="outline" size="icon" className="size-9" aria-label="Server actions">
						<Ellipsis className="size-4" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" className="w-[280px] p-1.5">
					{canManageServers ? (
						<DropdownMenuItem
							onSelect={() => setEditOpen(true)}
							className="h-[44px] gap-2.5 px-2.5"
						>
							<Pencil className="size-[15px] shrink-0 text-muted-foreground" aria-hidden />
							<span className="flex min-w-0 flex-1 flex-col gap-0.5">
								<span className="text-[13px] leading-normal font-medium">Edit server…</span>
								<span className="text-[11px] leading-normal text-subtle">
									Name, description, view scope, tags
								</span>
							</span>
						</DropdownMenuItem>
					) : null}

					<DropdownMenuItem onSelect={() => toggle(server.id)} className="h-[44px] gap-2.5 px-2.5">
						<Pin className="size-[15px] shrink-0 text-muted-foreground" aria-hidden />
						<span className="flex min-w-0 flex-1 flex-col gap-0.5">
							<span className="text-[13px] leading-normal font-medium">
								{isPinned ? "Unpin from switcher" : "Pin to switcher"}
							</span>
							<span className="text-[11px] leading-normal text-subtle">
								Keeps it on top with a 1–3 shortcut
							</span>
						</span>
					</DropdownMenuItem>

					{canManageServers ? (
						<DropdownMenuItem onSelect={copyInstallCommand} className="h-[44px] gap-2.5 px-2.5">
							<Terminal className="size-[15px] shrink-0 text-muted-foreground" aria-hidden />
							<span className="flex min-w-0 flex-1 flex-col gap-0.5">
								<span className="text-[13px] leading-normal font-medium">Copy install command</span>
								<span className="text-[11px] leading-normal text-subtle">
									Reinstall the agent on this host
								</span>
							</span>
						</DropdownMenuItem>
					) : null}

					{canViewEvents ? (
						<DropdownMenuItem
							onSelect={() => navigate(`/events?server=${server.id}`)}
							className="h-[44px] gap-2.5 px-2.5"
						>
							<Activity className="size-[15px] shrink-0 text-muted-foreground" aria-hidden />
							<span className="flex min-w-0 flex-1 flex-col gap-0.5">
								<span className="text-[13px] leading-normal font-medium">View activity</span>
								<span className="text-[11px] leading-normal text-subtle">
									Events and audit for this server
								</span>
							</span>
						</DropdownMenuItem>
					) : null}

					{canManageServers ? (
						<>
							<DropdownMenuSeparator />

							<DropdownMenuItem
								onSelect={() => setDeleteOpen(true)}
								className="h-[44px] gap-2.5 px-2.5"
							>
								<Trash2 className="size-[15px] shrink-0 text-destructive" aria-hidden />
								<span className="flex min-w-0 flex-1 flex-col gap-0.5">
									<span className="text-[13px] leading-normal font-medium text-destructive">
										Delete server…
									</span>
									<span className="text-[11px] leading-normal text-subtle">
										Removes it and its history from Dockeeper
									</span>
								</span>
							</DropdownMenuItem>
						</>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>

			{canManageServers ? (
				<>
					<EditServerDialog open={editOpen} onOpenChange={setEditOpen} server={server} />

					<CascadeDeleteDialog
						open={deleteOpen}
						onOpenChange={setDeleteOpen}
						entityType="server"
						entityId={server.id}
						entityName={server.name}
						onConfirm={() => {
							void handleDeleteConfirm();
						}}
					/>
				</>
			) : null}
		</>
	);
}
