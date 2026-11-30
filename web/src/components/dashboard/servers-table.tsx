import { CircleCheck, CircleDashed, CircleX, Ellipsis, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { formatSince, percentTone } from "@/lib/overview";
import { cn } from "@/lib/utils";
import type { ServerRecord } from "@/types/pocketbase";
import { OverviewPanel } from "./overview-panel";

interface ServersTableProps {
	servers: ServerRecord[];
	byServer: Record<string, number>;
	containersPending: boolean;
	containersError: boolean;
	pending: boolean;
	error: boolean;
	canViewServers: boolean;
	onRetry: () => void;
}

const toneBar = {
	primary: "bg-primary",
	warning: "bg-warning",
	destructive: "bg-destructive",
};

const toneText = {
	primary: "text-muted-foreground",
	warning: "text-warning",
	destructive: "text-destructive",
};

function uptimeLabel(seconds: number): string {
	if (!seconds || seconds <= 0) return "—";
	return `${Math.floor(seconds / 86_400)}d`;
}

function StatusIcon({ server }: { server: ServerRecord }) {
	if (server.status === "offline")
		return <CircleX className="size-4 text-destructive" role="img" aria-label="Offline" />;
	if (server.status === "error")
		return <TriangleAlert className="size-4 text-destructive" role="img" aria-label="Error" />;
	if (server.status === "pending")
		return <CircleDashed className="size-4 text-subtle" role="img" aria-label="Pending" />;
	if (server.connectivity_status === "degraded")
		return <TriangleAlert className="size-4 text-warning" role="img" aria-label="Degraded" />;
	return <CircleCheck className="size-4 text-primary" role="img" aria-label="Online" />;
}

function MetricCell({ value, unavailable }: { value: number; unavailable: boolean }) {
	if (unavailable) {
		return <span className="text-[12px] text-muted-foreground">—</span>;
	}

	const tone = percentTone(value);
	return (
		<div className="flex items-center gap-2">
			<span className="h-1 w-10 overflow-hidden rounded-full bg-secondary">
				<span
					className={cn("block h-1 rounded-full", toneBar[tone])}
					style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
				/>
			</span>
			<span
				className={cn(
					"text-[12px] tabular-nums",
					tone === "primary" ? "text-muted-foreground" : toneText[tone],
				)}
			>
				{Math.round(value)}%
			</span>
		</div>
	);
}

export function ServersTable({
	servers,
	byServer,
	containersPending,
	containersError,
	pending,
	error,
	canViewServers,
	onRetry,
}: ServersTableProps) {
	const renderBody = () => {
		if (pending) {
			return (
				<div className="px-6 py-7">
					<QueryState variant="loading" title="Loading servers" caption={false}>
						<div className="flex flex-col gap-3">
							{Array.from({ length: 4 }).map((_, index) => (
								<div key={index} className="grid grid-cols-6 gap-3">
									{Array.from({ length: 6 }).map((__, cell) => (
										<Skeleton key={cell} className="h-4 w-full" />
									))}
								</div>
							))}
						</div>
					</QueryState>
				</div>
			);
		}

		if (error) {
			return (
				<div className="px-6 py-7">
					<QueryState
						variant="error"
						title="Couldn't load servers"
						description="The manager didn't answer. The other sections keep working."
						onRetry={onRetry}
					/>
				</div>
			);
		}

		if (servers.length === 0) {
			return (
				<div className="px-6 py-7">
					<QueryState
						variant="empty"
						title="No servers yet"
						description="Connect a server to see its health here."
					/>
				</div>
			);
		}

		return (
			<div className="overflow-x-auto">
				<div className="min-w-[720px]">
					<Table>
						<TableHeader className="bg-background">
							<TableRow className="border-0 hover:bg-transparent">
								<TableHead className="h-9 pl-5 pr-1.5 text-[12px] font-medium text-subtle">
									Server
								</TableHead>
								<TableHead className="h-9 w-[100px] px-1.5 text-[12px] font-medium text-subtle">
									CPU
								</TableHead>
								<TableHead className="h-9 w-[100px] px-1.5 text-[12px] font-medium text-subtle">
									Memory
								</TableHead>
								<TableHead className="h-9 w-[100px] px-1.5 text-[12px] font-medium text-subtle">
									Disk
								</TableHead>
								<TableHead className="h-9 w-[72px] px-1.5 text-[12px] font-medium text-subtle">
									Containers
								</TableHead>
								<TableHead className="h-9 w-[56px] px-1.5 text-[12px] font-medium text-subtle">
									Uptime
								</TableHead>
								<TableHead className="h-9 w-12 pl-1.5 pr-5" />
							</TableRow>
						</TableHeader>
						<TableBody>
							{servers.map((server) => {
								const offline = server.status === "offline";
								const unavailable = server.status !== "online";
								return (
									<TableRow
										key={server.id}
										className={cn(
											"h-14 border-0 hover:bg-secondary/40",
											offline && "bg-destructive/5 hover:bg-destructive/5",
										)}
									>
										<TableCell className="pl-5 pr-1.5">
											<div className="flex items-center gap-2.5">
												<StatusIcon server={server} />
												<div className="flex min-w-0 flex-col gap-0.5">
													{canViewServers ? (
														<Link
															to={`/servers/${server.id}`}
															className="truncate text-[14px] font-medium hover:underline"
														>
															{server.name}
														</Link>
													) : (
														<span className="truncate text-[14px] font-medium">{server.name}</span>
													)}
													<span className="truncate text-[12px] text-subtle">
														{server.os}/{server.arch} · {server.agent_version}
													</span>
												</div>
											</div>
										</TableCell>
										<TableCell className="px-1.5">
											<MetricCell value={server.current_cpu} unavailable={unavailable} />
										</TableCell>
										<TableCell className="px-1.5">
											<MetricCell value={server.current_ram} unavailable={unavailable} />
										</TableCell>
										<TableCell className="px-1.5">
											<MetricCell value={server.current_disk} unavailable={unavailable} />
										</TableCell>
										<TableCell className="px-1.5">
											{containersPending ? (
												<Skeleton className="h-3 w-6" />
											) : containersError ? (
												<span className="text-[13px] text-muted-foreground">—</span>
											) : server.orchestrator === "none" ? (
												<span className="text-[13px] text-subtle">host-only</span>
											) : (
												<span className="text-[13px] tabular-nums">{byServer[server.id] ?? 0}</span>
											)}
										</TableCell>
										<TableCell className="px-1.5">
											{offline ? (
												<span className="text-[12px] text-destructive">
													{formatSince(server.last_seen)}
												</span>
											) : server.status === "error" ? (
												<span className="text-[12px] text-destructive">Error</span>
											) : server.status === "pending" ? (
												<span className="text-[12px] text-subtle">Pending</span>
											) : (
												<span className="text-[12px] text-muted-foreground">
													{uptimeLabel(server.uptime_seconds)}
												</span>
											)}
										</TableCell>
										<TableCell className="pl-1.5 pr-5 text-right">
											{canViewServers ? (
												<DropdownMenu>
													<DropdownMenuTrigger asChild>
														<Button variant="ghost" size="icon-xs" aria-label="Server actions">
															<Ellipsis aria-hidden />
														</Button>
													</DropdownMenuTrigger>
													<DropdownMenuContent align="end">
														<DropdownMenuItem asChild>
															<Link to={`/servers/${server.id}`}>Open server</Link>
														</DropdownMenuItem>
													</DropdownMenuContent>
												</DropdownMenu>
											) : null}
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
				</div>
			</div>
		);
	};

	return (
		<OverviewPanel
			title="Servers"
			count={pending || error || servers.length === 0 ? undefined : servers.length}
			linkLabel={canViewServers ? "Manage servers" : undefined}
			linkHref="/servers"
		>
			{renderBody()}
		</OverviewPanel>
	);
}
