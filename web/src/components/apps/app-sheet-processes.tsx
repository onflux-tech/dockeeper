import { Link } from "react-router";
import { ArrowUpRight, EyeOff, Info, RefreshCw } from "lucide-react";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { formatAppPorts } from "@/lib/apps";
import { formatBytes, relativeTime } from "@/lib/format";
import type { HostAppRecord, HostProcessRecord } from "@/types/pocketbase";

interface AppSheetProcessesProps {
	app: HostAppRecord;
	processes: HostProcessRecord[];
}

export function AppSheetProcesses({ app, processes }: AppSheetProcessesProps) {
	const pids = app.pids ?? [];
	const processByPid = new Map<number, HostProcessRecord>();
	for (const p of processes) {
		processByPid.set(p.pid, p);
	}

	const trackedCount = pids.filter((pid) => processByPid.has(pid)).length;
	const ports = formatAppPorts(app.ports, 10);

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div className="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-4">
					<div>
						<p className="text-xs text-muted-foreground">Processes</p>
						<p className="mt-1 font-mono text-xl font-semibold tabular-nums">{pids.length}</p>
						<p className="text-[11px] text-muted-foreground">
							PIDs from {app.source === "pm2" ? "PM2" : app.source}
						</p>
					</div>
					<div>
						<p className="text-xs text-muted-foreground">CPU avg</p>
						<p className="mt-1 font-mono text-xl font-semibold tabular-nums">
							{app.cpu_percent.toFixed(1)}%
						</p>
						<p className="text-[11px] text-muted-foreground">whole app</p>
					</div>
					<div>
						<p className="text-xs text-muted-foreground">Memory</p>
						<p className="mt-1 font-mono text-xl font-semibold tabular-nums">
							{app.mem_bytes > 0 ? formatBytes(app.mem_bytes, 0) : "—"}
						</p>
						<p className="text-[11px] text-muted-foreground">whole app</p>
					</div>
					<div>
						<p className="text-xs text-muted-foreground">Tracked</p>
						<p className="mt-1 font-mono text-xl font-semibold tabular-nums">
							{trackedCount} of {pids.length}
						</p>
						<p className="text-[11px] text-muted-foreground">PIDs with numbers</p>
					</div>
				</div>
				<div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
					<RefreshCw className="h-3 w-3" />
					<span>updated {relativeTime(app.last_seen)} · every 15 s</span>
				</div>
			</div>

			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead className="w-24">PID</TableHead>
							<TableHead>Name</TableHead>
							<TableHead className="w-28">CPU avg</TableHead>
							<TableHead className="w-28">Memory</TableHead>
							<TableHead className="w-20">Threads</TableHead>
							<TableHead className="w-28">Last seen</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{pids.length === 0 ? (
							<TableRow>
								<TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
									No active PIDs reported for this app.
								</TableCell>
							</TableRow>
						) : (
							pids.map((pid) => {
								const proc = processByPid.get(pid);
								if (!proc) {
									return (
										<TableRow key={pid}>
											<TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
												{pid}
											</TableCell>
											<TableCell className="text-xs text-muted-foreground" colSpan={5}>
												<span className="inline-flex items-center gap-1.5">
													<EyeOff className="h-3.5 w-3.5" />
													Outside the host&apos;s top 50
												</span>
											</TableCell>
										</TableRow>
									);
								}
								return (
									<TableRow key={pid}>
										<TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
											{proc.pid}
										</TableCell>
										<TableCell className="font-mono text-xs font-medium">{proc.name}</TableCell>
										<TableCell className="font-mono text-xs tabular-nums">
											{proc.cpu_percent > 0 ? `${proc.cpu_percent.toFixed(1)}%` : "0.0%"}
										</TableCell>
										<TableCell className="font-mono text-xs tabular-nums">
											{proc.mem_bytes > 0 ? formatBytes(proc.mem_bytes, 0) : "—"}
										</TableCell>
										<TableCell className="font-mono text-xs tabular-nums">
											{proc.threads > 0 ? proc.threads : "—"}
										</TableCell>
										<TableCell className="font-mono text-xs text-muted-foreground">
											{relativeTime(proc.last_seen)}
										</TableCell>
									</TableRow>
								);
							})
						)}
					</TableBody>
				</Table>
			</div>

			<div className="flex items-start gap-2.5 rounded-[10px] border border-border bg-card p-3 text-xs text-muted-foreground">
				<Info className="mt-0.5 h-4 w-4 shrink-0" />
				<p>
					CPU avg is each process&apos;s average since it started, per core, so it is not the
					current load. The agent keeps the host&apos;s top 50 processes by that number, refreshed
					every 15 seconds. The app&apos;s own CPU and memory above cover all of its PIDs.
				</p>
			</div>

			<div className="space-y-2">
				<p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
					LISTENING
				</p>
				<div className="flex flex-wrap items-center gap-2">
					{ports.all.length > 0 ? (
						ports.all.map((port) => (
							<span
								key={port}
								className="rounded-md border border-border bg-secondary px-2 py-1 font-mono text-xs text-foreground"
							>
								{port}
							</span>
						))
					) : (
						<span className="text-xs text-muted-foreground">No listening ports reported</span>
					)}
					<span className="text-xs text-muted-foreground">
						From the host&apos;s listening sockets. Only TCP is collected.
					</span>
				</div>
				<Link
					to={`/servers/${app.server}?tab=processes`}
					className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
				>
					See all host processes
					<ArrowUpRight className="h-3.5 w-3.5" />
				</Link>
			</div>
		</div>
	);
}
