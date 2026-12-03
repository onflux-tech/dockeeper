import { useState } from "react";
import { Box, Ellipsis, Link2, Lock, Plug, Plus, Shield, Trash2, Unlink2 } from "lucide-react";
import { ConnectDialog } from "@/components/networks/connect-dialog";
import { CreateNetworkDialog } from "@/components/networks/create-network-dialog";
import { DisconnectDialog } from "@/components/networks/disconnect-dialog";
import { RemoveNetworkDialog } from "@/components/networks/remove-network-dialog";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	canConnectToNetwork,
	containersOnNetwork,
	isOnNetwork,
	isProtectedDockerNetwork,
	networkFlags,
	networkSummary,
	sortNetworks,
} from "@/lib/docker-networks";
import { cn } from "@/lib/utils";
import type { NetworkRecord, ServerContainer } from "@/types/pocketbase";
import { RailPanel, RailRows } from "./rail-panel";
import { plural } from "@/lib/format";

interface DockerNetworksPanelProps {
	serverId: string;
	serverName: string;
	networks: NetworkRecord[];
	containers: ServerContainer[] | null;
	canManage: boolean;
	isPending: boolean;
	isError: boolean;
	onRetry: () => void;
	containersReason?: string;
	onRetryContainers?: () => void;
}

type Target =
	| { type: "create" }
	| { type: "connect" | "disconnect" | "remove"; network: NetworkRecord };

const REVEAL =
	"flex w-0 items-center gap-1 overflow-hidden opacity-0 group-focus-within:w-auto group-focus-within:overflow-visible group-focus-within:opacity-100 group-hover:w-auto group-hover:overflow-visible group-hover:opacity-100 has-data-[state=open]:w-auto has-data-[state=open]:opacity-100 [@media(hover:none)]:w-auto [@media(hover:none)]:opacity-100";
const ITEM = "h-8 gap-2.5 rounded-md px-2.5 text-[13px] [&_svg]:size-[15px]!";
const FLAG_ICON = { internal: Lock, "built-in": Shield };

export function DockerNetworksPanel({
	serverId,
	serverName,
	networks,
	containers,
	canManage,
	isPending,
	isError,
	onRetry,
	containersReason,
	onRetryContainers,
}: DockerNetworksPanelProps) {
	const [target, setTarget] = useState<Target | null>(null);
	const close = () => setTarget(null);
	const membersOf = (network: NetworkRecord) =>
		containers ? containersOnNetwork(containers, network.name) : null;

	return (
		<>
			<RailPanel
				title="Docker networks"
				count={isPending || isError ? null : networks.length}
				action={
					canManage ? (
						<Button
							variant="outline"
							className="h-7 gap-[5px] rounded-[7px] px-2.5 text-xs has-[>svg]:px-2.5"
							onClick={() => setTarget({ type: "create" })}
						>
							<Plus className="size-[13px]" />
							New
						</Button>
					) : null
				}
			>
				{isError && networks.length === 0 ? (
					<div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
						<span className="text-xs text-subtle">Couldn't load networks</span>
						<Button variant="secondary" size="sm" onClick={onRetry}>
							Retry
						</Button>
					</div>
				) : (
					<RailRows
						items={sortNetworks(networks, containers)}
						pending={isPending}
						empty="No networks on this host"
					>
						{(network) => (
							<NetworkRow
								key={network.id}
								network={network}
								members={membersOf(network)}
								unknownReason={containers ? undefined : containersReason}
								canManage={canManage}
								onPick={(type) => setTarget({ type, network })}
							/>
						)}
					</RailRows>
				)}
				{onRetryContainers && containers === null ? (
					<div
						role="status"
						className="flex items-center justify-between gap-2 border-t border-border px-4 py-3"
					>
						<span className="text-xs text-subtle">{containersReason}</span>
						<Button variant="secondary" size="sm" onClick={onRetryContainers}>
							Retry
						</Button>
					</div>
				) : null}
			</RailPanel>

			{target?.type === "create" ? (
				<CreateNetworkDialog open onOpenChange={close} serverID={serverId} />
			) : null}
			{target?.type === "connect" ? (
				<ConnectDialog
					network={target.network}
					serverName={serverName}
					containers={(containers ?? []).filter((c) => !isOnNetwork(c, target.network.name))}
					onClose={close}
				/>
			) : null}
			{target?.type === "disconnect" ? (
				<DisconnectDialog
					network={target.network}
					serverName={serverName}
					containers={membersOf(target.network) ?? []}
					onClose={close}
				/>
			) : null}
			{target?.type === "remove" ? (
				<RemoveNetworkDialog
					network={target.network}
					serverName={serverName}
					connected={membersOf(target.network)?.length ?? null}
					unknownReason={
						containersReason === "Missing containers.view"
							? "Unknown without containers.view"
							: containersReason
					}
					onClose={close}
				/>
			) : null}
		</>
	);
}

function NetworkRow({
	network,
	members,
	unknownReason,
	canManage,
	onPick,
}: {
	network: NetworkRecord;
	members: ServerContainer[] | null;
	unknownReason?: string;
	canManage: boolean;
	onPick: (type: "connect" | "disconnect" | "remove") => void;
}) {
	const protectedNetwork = isProtectedDockerNetwork(network);
	const connectable = members !== null && canConnectToNetwork(network);
	const count = members?.length ?? 0;
	const heading = protectedNetwork
		? `${network.name} · Docker built-in`
		: [network.name, network.driver, members ? plural(count, "container") : ""]
				.filter(Boolean)
				.join(" · ");

	return (
		<li className="group flex h-[47.5px] items-center gap-2.5 border-t border-border px-4 hover:bg-secondary has-data-[state=open]:bg-secondary">
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span
					data-testid="network-name"
					className="truncate text-[13px] font-medium"
					title={network.name}
				>
					{network.name}
				</span>
				<span className="truncate font-mono text-[11px] text-subtle">
					{networkSummary(network)}
				</span>
			</span>
			{networkFlags(network).map((flag) => {
				const Icon = FLAG_ICON[flag];
				return (
					<span
						key={flag}
						className="flex shrink-0 items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground"
					>
						<Icon className="size-[11px]" aria-hidden />
						{flag}
					</span>
				);
			})}
			{canManage ? (
				<span className={REVEAL}>
					<span className="flex shrink-0" title={unknownReason}>
						<Button
							variant="outline"
							className="size-7 shrink-0 rounded-md bg-card p-0"
							aria-label={`Connect a container to ${network.name}`}
							disabled={!connectable}
							onClick={() => onPick("connect")}
						>
							<Plug className="size-3.5" />
						</Button>
					</span>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="ghost"
								className="size-7 shrink-0 rounded-md p-0"
								aria-label={`Actions for ${network.name}`}
							>
								<Ellipsis className="size-[15px]" />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent
							align="end"
							className="w-64 rounded-[10px] border-border-strong bg-popover p-1.5 shadow-menu"
						>
							<DropdownMenuLabel className="px-2.5 pt-1.5 pb-1 text-xs font-normal tracking-normal wrap-anywhere text-subtle">
								{heading}
							</DropdownMenuLabel>
							<DropdownMenuItem
								className={cn(ITEM, unknownReason && "data-[disabled]:pointer-events-auto")}
								title={unknownReason}
								disabled={!connectable}
								onSelect={() => onPick("connect")}
							>
								<Link2 />
								Connect container…
							</DropdownMenuItem>
							<DropdownMenuItem
								className={cn(ITEM, unknownReason && "data-[disabled]:pointer-events-auto")}
								title={unknownReason}
								disabled={count === 0}
								onSelect={() => onPick("disconnect")}
							>
								<Unlink2 />
								Disconnect container…
							</DropdownMenuItem>
							<DropdownMenuSeparator className="bg-border-strong" />
							{protectedNetwork ? (
								<DropdownMenuItem className={`${ITEM} data-[disabled]:opacity-45`} disabled>
									<Lock />
									Protected
									<span className="ml-auto text-xs text-subtle">built-in</span>
								</DropdownMenuItem>
							) : (
								<DropdownMenuItem
									variant="destructive"
									className={`${ITEM} data-[disabled]:opacity-45`}
									disabled={count > 0}
									onSelect={() => onPick("remove")}
								>
									<Trash2 />
									Remove network…
									{count > 0 ? <span className="ml-auto text-xs text-subtle">in use</span> : null}
								</DropdownMenuItem>
							)}
						</DropdownMenuContent>
					</DropdownMenu>
				</span>
			) : null}
			{members === null ? null : (
				<span
					data-testid="network-count"
					className="flex w-10 shrink-0 items-center justify-end gap-[5px]"
				>
					<Box className="size-3 text-subtle" aria-hidden />
					<span className="font-mono text-xs text-muted-foreground">{count}</span>
				</span>
			)}
		</li>
	);
}
