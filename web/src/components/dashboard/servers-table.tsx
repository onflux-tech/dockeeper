import { CircleDashed, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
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
import { formatUptime } from "@/lib/format";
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

const toneText = {
	primary: "text-primary",
	warning: "text-warning",
	destructive: "text-destructive",
};

const toneBar = {
	primary: "bg-primary",
	warning: "bg-warning",
	destructive: "bg-destructive",
};

function MetricCell({ value, unavailable }: { value: number; unavailable: boolean }) {
	if (unavailable) return <span className="text-xs text-muted-foreground">—</span>;

	const tone = percentTone(value);
	return (
		<div className="flex items-center gap-2">
			<span className={cn("text-xs tabular-nums", toneText[tone])}>{Math.round(value)}%</span>
			<span className="h-1 w-10 overflow-hidden rounded-full bg-secondary">
				<span
					className={cn("block h-1 rounded-full", toneBar[tone])}
					style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
				/>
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
			);
		}

		if (error) {
			return (
				<QueryState
					variant="error"
					title="Couldn't load servers"
					description="The server list failed to load."
					onRetry={onRetry}
				/>
			);
		}

		if (servers.length === 0) {
			return (
				<QueryState
					variant="empty"
					title="No servers yet"
					description="Connect a server to see its health here."
				/>
			);
		}

		return (
			<div className="-mx-5 overflow-x-auto">
				<div className="min-w-[720px] px-5">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Server</TableHead>
								<TableHead>CPU</TableHead>
								<TableHead>Memory</TableHead>
								<TableHead>Disk</TableHead>
								<TableHead>Containers</TableHead>
								<TableHead>Uptime</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{servers.map((server) => {
								const offline = server.status === "offline";
								const unavailable = server.status !== "online";
								return (
									<TableRow key={server.id} className={cn(offline && "bg-destructive/5")}>
										<TableCell>
											<div className="flex flex-col">
												{canViewServers ? (
													<Link
														to={`/servers/${server.id}`}
														className="text-sm font-medium hover:underline"
													>
														{server.name}
													</Link>
												) : (
													<span className="text-sm font-medium">{server.name}</span>
												)}
												<span className="text-xs text-muted-foreground">
													{server.os}/{server.arch} · {server.agent_version}
												</span>
											</div>
										</TableCell>
										<TableCell>
											<MetricCell value={server.current_cpu} unavailable={unavailable} />
										</TableCell>
										<TableCell>
											<MetricCell value={server.current_ram} unavailable={unavailable} />
										</TableCell>
										<TableCell>
											<MetricCell value={server.current_disk} unavailable={unavailable} />
										</TableCell>
										<TableCell>
											{containersPending ? (
												<Skeleton className="h-3 w-6" />
											) : containersError ? (
												<span className="text-xs text-muted-foreground">—</span>
											) : server.orchestrator === "none" ? (
												<span className="text-xs text-muted-foreground">host-only</span>
											) : (
												<span className="text-xs tabular-nums">{byServer[server.id] ?? 0}</span>
											)}
										</TableCell>
										<TableCell>
											{offline ? (
												<span className="text-xs text-destructive">
													{formatSince(server.last_seen)}
												</span>
											) : server.status === "error" ? (
												<span className="flex items-center gap-1 text-xs text-destructive">
													<TriangleAlert className="size-3" aria-hidden />
													Error
												</span>
											) : server.status === "pending" ? (
												<span className="flex items-center gap-1 text-xs text-muted-foreground">
													<CircleDashed className="size-3" aria-hidden />
													Pending
												</span>
											) : (
												<span className="text-xs text-muted-foreground">
													{formatUptime(server.uptime_seconds)}
												</span>
											)}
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
			count={servers.length}
			linkLabel={canViewServers ? "Manage servers" : undefined}
			linkHref="/servers"
		>
			{renderBody()}
		</OverviewPanel>
	);
}
