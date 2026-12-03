import { Box, Cog, Globe, Hexagon, Lock, Terminal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ListeningPort, PortOwnerKind } from "@/lib/listening-ports";
import { cn } from "@/lib/utils";
import { RailPanel, RailRows } from "./rail-panel";

const OWNER_ICON: Record<PortOwnerKind, LucideIcon> = {
	container: Box,
	systemd: Cog,
	pm2: Hexagon,
	process: Terminal,
};

function sourceNote(containersKnown: boolean, hostKnown: boolean): string {
	if (containersKnown && hostKnown) {
		return "Bind address comes from Docker. Host app ports are reported without one.";
	}
	return [
		containersKnown ? "" : "Container ports need containers.view.",
		hostKnown ? "" : "Host app ports need host.apps.view.",
	]
		.filter(Boolean)
		.join(" ");
}

function Address({ row }: { row: ListeningPort }) {
	if (row.addressKind === "none") {
		return <span className="font-mono text-[11px] text-subtle">{row.address}</span>;
	}
	const loopback = row.addressKind === "loopback";
	const Icon = loopback ? Lock : Globe;
	return (
		<span className="flex shrink-0 items-center gap-[5px]">
			<Icon className="size-[11px] text-subtle" aria-hidden />
			<span
				className={cn("font-mono text-[11px]", loopback ? "text-subtle" : "text-muted-foreground")}
			>
				{row.address}
			</span>
		</span>
	);
}

export function ListeningPortsPanel({
	ports,
	containersKnown,
	hostKnown,
	isPending,
	failed = false,
	onRetry,
}: {
	ports: ListeningPort[];
	containersKnown: boolean;
	hostKnown: boolean;
	isPending: boolean;
	failed?: boolean;
	onRetry?: () => void;
}) {
	return (
		<RailPanel
			title="Listening ports"
			count={isPending || (failed && ports.length === 0) ? null : ports.length}
			note={sourceNote(containersKnown, hostKnown)}
		>
			<RailRows
				items={ports}
				pending={isPending}
				empty={failed ? (onRetry ? null : "Couldn't load ports") : "No published ports"}
			>
				{(row) => {
					const Owner = OWNER_ICON[row.ownerKind];
					return (
						<li
							key={row.key}
							className="flex h-[35.5px] items-center gap-2.5 border-t border-border px-4"
						>
							<span className="w-16 shrink-0 font-mono text-xs font-medium">{row.key}</span>
							<span className="flex min-w-0 flex-1 items-center gap-1.5">
								<Owner className="size-3 shrink-0 text-subtle" aria-hidden />
								<span className="truncate text-xs text-muted-foreground" title={row.owner}>
									{row.owner}
								</span>
							</span>
							<Address row={row} />
						</li>
					);
				}}
			</RailRows>
			{failed && !isPending && (ports.length > 0 || onRetry) ? (
				<div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
					<span className="text-xs text-subtle">
						{ports.length > 0 ? "Some ports couldn't be loaded" : "Couldn't load ports"}
					</span>
					{onRetry ? (
						<Button variant="secondary" size="sm" onClick={onRetry}>
							Retry
						</Button>
					) : null}
				</div>
			) : null}
		</RailPanel>
	);
}
