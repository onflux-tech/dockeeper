import { useMemo } from "react";
import { ChevronsUpDown, Pin } from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { orderByPinned, usePinnedServers } from "@/hooks/use-pinned-servers";
import { useServers } from "@/hooks/use-servers";
import { cn } from "@/lib/utils";
import type { ServerRecord } from "@/types/pocketbase";

const statusDotColor: Record<ServerRecord["status"], string> = {
	online: "bg-primary",
	offline: "bg-subtle",
	error: "bg-destructive",
	pending: "bg-warning",
};

interface ServerSwitcherProps {
	server: ServerRecord;
}

export function ServerSwitcher({ server }: ServerSwitcherProps) {
	const { data: servers } = useServers();
	const { pinned, isPinned } = usePinnedServers();
	const navigate = useNavigate();

	const ordered = useMemo(() => orderByPinned(servers ?? [], pinned), [servers, pinned]);

	return (
		<div className="flex items-center gap-2 rounded-lg py-0.5 pr-1">
			<h1 className="text-[24px] leading-[normal] font-semibold tracking-[-0.4px] sm:whitespace-nowrap">
				{server.name}
			</h1>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button
						variant="secondary"
						size="icon"
						className="size-[26px] rounded-[6px]"
						aria-label="Switch server"
					>
						<ChevronsUpDown className="size-[15px] text-muted-foreground" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-64">
					<DropdownMenuLabel>Servers</DropdownMenuLabel>
					{ordered.map((item, index) => (
						<DropdownMenuItem
							key={item.id}
							onSelect={() => navigate(`/servers/${item.id}`)}
							className="gap-2"
						>
							<span
								className={cn(
									"size-2 shrink-0 rounded-full",
									statusDotColor[item.status] ?? "bg-subtle",
								)}
								aria-hidden
							/>
							<span className="flex-1 truncate">{item.name}</span>
							{isPinned(item.id) ? (
								<Pin className="size-3.5 text-muted-foreground" aria-hidden />
							) : null}
							{index < 3 ? (
								<span className="font-mono text-[11px] text-subtle">{index + 1}</span>
							) : null}
						</DropdownMenuItem>
					))}
					{ordered.length === 0 ? (
						<>
							<DropdownMenuSeparator />
							<span className="px-2 py-1.5 text-[11px] leading-[16px] text-subtle">
								No servers yet.
							</span>
						</>
					) : null}
				</DropdownMenuContent>
			</DropdownMenu>
		</div>
	);
}
