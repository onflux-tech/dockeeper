import { useState } from "react";
import {
	Archive,
	ArchiveRestore,
	CheckCircle2,
	Pencil,
	Play,
	Plus,
	ShieldCheck,
	XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { describeCron, formatBytes, relativeTime } from "@/lib/format";
import type { BackupPolicyRecord, BackupRecordRecord, HostAppRecord } from "@/types/pocketbase";

interface AppSheetBackupsProps {
	app: HostAppRecord;
	policies: BackupPolicyRecord[];
	records: BackupRecordRecord[];
	serverOnline: boolean;
	canViewBackups: boolean;
	canManageBackups: boolean;
	triggerPending: boolean;
	onTriggerBackup: (policyId: string) => void;
	onAddPolicy: () => void;
	onEditPolicy: (policy: BackupPolicyRecord) => void;
	onRestoreRecord: (record: BackupRecordRecord, policy?: BackupPolicyRecord) => void;
}

function tookLabel(startedAt: string, completedAt: string): string {
	if (!startedAt || !completedAt) return "—";
	const s = new Date(startedAt.includes(" ") ? startedAt.replace(" ", "T") : startedAt).getTime();
	const c = new Date(
		completedAt.includes(" ") ? completedAt.replace(" ", "T") : completedAt,
	).getTime();
	if (Number.isNaN(s) || Number.isNaN(c) || c < s) return "—";
	return `${Math.max(1, Math.round((c - s) / 1000))} s`;
}

function checksumShort(manifest: Record<string, unknown> | null): string {
	const raw = manifest && typeof manifest.checksum === "string" ? manifest.checksum : "";
	if (!raw) return "—";
	if (raw.length <= 10) return raw;
	return `${raw.slice(0, 4)}…${raw.slice(-4)}`;
}

export function AppSheetBackups({
	app,
	policies,
	records,
	serverOnline,
	canViewBackups,
	canManageBackups,
	triggerPending,
	onTriggerBackup,
	onAddPolicy,
	onEditPolicy,
	onRestoreRecord,
}: AppSheetBackupsProps) {
	const [showAll, setShowAll] = useState(false);

	if (!canViewBackups) {
		return (
			<div className="rounded-[10px] border border-border bg-card p-6 text-center text-sm text-muted-foreground">
				Missing backups.view permission to view backup recipes and runs.
			</div>
		);
	}

	const disabledReason = !canManageBackups
		? "Missing backups.manage"
		: !serverOnline
			? "Server is offline"
			: undefined;

	const policy = policies[0];
	const visibleRecords = showAll ? records : records.slice(0, 5);

	return (
		<div className="flex flex-col gap-4">
			{policy ? (
				<div className="rounded-[10px] border border-border bg-card p-3.5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<Archive className="h-4 w-4 text-muted-foreground" />
							<span className="text-sm font-semibold">{describeCron(policy.schedule)}</span>
							<Badge variant={policy.enabled ? "default" : "secondary"}>
								{policy.enabled ? "enabled" : "disabled"}
							</Badge>
						</div>
						<div className="flex items-center gap-1.5">
							<TooltipProvider>
								<Tooltip>
									<TooltipTrigger asChild>
										<span className="inline-flex">
											<Button
												size="sm"
												variant="outline"
												className="h-7 text-xs"
												onClick={() => onTriggerBackup(policy.id)}
												disabled={!!disabledReason || triggerPending}
											>
												<Play className="mr-1 h-3.5 w-3.5" />
												Run now
											</Button>
										</span>
									</TooltipTrigger>
									{disabledReason ? <TooltipContent>{disabledReason}</TooltipContent> : null}
								</Tooltip>
							</TooltipProvider>
							<TooltipProvider>
								<Tooltip>
									<TooltipTrigger asChild>
										<span className="inline-flex">
											<Button
												size="sm"
												variant="ghost"
												className="h-7 text-xs"
												onClick={() => onEditPolicy(policy)}
												disabled={!!disabledReason}
											>
												<Pencil className="mr-1 h-3.5 w-3.5" />
												Edit
											</Button>
										</span>
									</TooltipTrigger>
									{disabledReason ? <TooltipContent>{disabledReason}</TooltipContent> : null}
								</Tooltip>
							</TooltipProvider>
						</div>
					</div>

					<div className="mt-3 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
						<div className="space-y-1.5">
							<div className="flex gap-3">
								<span className="w-16 shrink-0 text-muted-foreground">Paths</span>
								<span className="font-mono text-foreground">
									{policy.paths?.length ? policy.paths.join(", ") : "—"}
								</span>
							</div>
							<div className="flex gap-3">
								<span className="w-16 shrink-0 text-muted-foreground">Excludes</span>
								<span className="font-mono text-foreground">
									{policy.exclude?.length ? policy.exclude.join(", ") : "—"}
								</span>
							</div>
							<div className="flex gap-3">
								<span className="w-16 shrink-0 text-muted-foreground">Max size</span>
								<span className="font-mono text-foreground">
									{policy.max_bytes > 0 ? `${formatBytes(policy.max_bytes, 0)} per archive` : "—"}
								</span>
							</div>
						</div>
						<div className="space-y-1.5">
							<div className="flex gap-3">
								<span className="w-16 shrink-0 text-muted-foreground">Keeps</span>
								<span className="font-mono text-foreground">
									{policy.retention_days} days, then deleted from S3
								</span>
							</div>
							<div className="flex gap-3">
								<span className="w-16 shrink-0 text-muted-foreground">Saves to</span>
								<span className="truncate font-mono text-foreground">
									s3://{policy.s3_bucket}/{policy.s3_prefix}
								</span>
							</div>
							<div className="flex gap-3">
								<span className="w-16 shrink-0 text-muted-foreground">Next run</span>
								<span className="font-mono text-foreground">
									{policy.enabled ? describeCron(policy.schedule) : "paused"}
								</span>
							</div>
						</div>
					</div>
				</div>
			) : (
				<div className="rounded-[10px] border border-dashed border-border bg-card p-6 text-center">
					<Archive className="mx-auto h-6 w-6 text-muted-foreground" />
					<p className="mt-2 text-sm font-medium">No backup recipe configured</p>
					<p className="mt-1 text-xs text-muted-foreground">
						Schedule encrypted S3 archives for {app.name} data paths.
					</p>
					<TooltipProvider>
						<Tooltip>
							<TooltipTrigger asChild>
								<span className="mt-3 inline-flex">
									<Button
										size="sm"
										variant="outline"
										onClick={onAddPolicy}
										disabled={!!disabledReason}
									>
										<Plus className="mr-1.5 h-3.5 w-3.5" />
										Add backup recipe
									</Button>
								</span>
							</TooltipTrigger>
							{disabledReason ? <TooltipContent>{disabledReason}</TooltipContent> : null}
						</Tooltip>
					</TooltipProvider>
				</div>
			)}

			<div className="space-y-2">
				<div className="flex items-center justify-between text-[11px] text-muted-foreground">
					<span className="font-medium uppercase tracking-wider">RUNS</span>
					<span>{records.length} recorded</span>
				</div>
				<div className="overflow-hidden rounded-[10px] border border-border bg-card">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Started</TableHead>
								<TableHead>Result</TableHead>
								<TableHead className="w-20">Size</TableHead>
								<TableHead className="w-16">Took</TableHead>
								<TableHead className="w-24">Checksum</TableHead>
								<TableHead className="w-24 text-right" />
							</TableRow>
						</TableHeader>
						<TableBody>
							{visibleRecords.length === 0 ? (
								<TableRow>
									<TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
										No backup runs recorded yet.
									</TableCell>
								</TableRow>
							) : (
								visibleRecords.map((rec) => (
									<TableRow
										key={rec.id}
										className={rec.status === "failed" ? "bg-destructive/5" : undefined}
									>
										<TableCell className="text-xs text-muted-foreground">
											{relativeTime(rec.started_at)}
										</TableCell>
										<TableCell className="text-xs">
											{rec.status === "success" ? (
												<span className="inline-flex items-center gap-1 text-primary">
													<CheckCircle2 className="h-3.5 w-3.5" />
													success
												</span>
											) : rec.status === "failed" ? (
												<div className="space-y-0.5">
													<span className="inline-flex items-center gap-1 text-destructive">
														<XCircle className="h-3.5 w-3.5" />
														failed
													</span>
													{rec.error ? (
														<p className="font-mono text-[11px] text-muted-foreground">
															{rec.error}
														</p>
													) : null}
												</div>
											) : (
												<Badge variant="secondary">{rec.status}</Badge>
											)}
										</TableCell>
										<TableCell className="font-mono text-xs">
											{rec.size > 0 ? formatBytes(rec.size, 1) : "—"}
										</TableCell>
										<TableCell className="font-mono text-xs text-muted-foreground">
											{tookLabel(rec.started_at, rec.completed_at)}
										</TableCell>
										<TableCell className="font-mono text-xs text-muted-foreground">
											{checksumShort(rec.manifest)}
										</TableCell>
										<TableCell className="text-right">
											{rec.status === "success" ? (
												<TooltipProvider>
													<Tooltip>
														<TooltipTrigger asChild>
															<span className="inline-flex">
																<Button
																	size="sm"
																	variant="outline"
																	className="h-7 text-xs"
																	onClick={() => onRestoreRecord(rec, policy)}
																	disabled={!!disabledReason}
																>
																	<ArchiveRestore className="mr-1 h-3.5 w-3.5" />
																	Restore
																</Button>
															</span>
														</TooltipTrigger>
														{disabledReason ? (
															<TooltipContent>{disabledReason}</TooltipContent>
														) : null}
													</Tooltip>
												</TooltipProvider>
											) : null}
										</TableCell>
									</TableRow>
								))
							)}
						</TableBody>
					</Table>
				</div>
				{records.length > 5 ? (
					<div className="flex items-center justify-between text-xs text-muted-foreground">
						<span>
							Showing {visibleRecords.length} of {records.length}
						</span>
						<button
							type="button"
							className="font-medium text-primary hover:underline"
							onClick={() => setShowAll((v) => !v)}
						>
							{showAll ? "Show less" : "Show all"}
						</button>
					</div>
				) : null}
			</div>

			<div className="flex items-start gap-2 rounded-[10px] border border-border bg-card p-3 text-xs text-muted-foreground">
				<ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
				<p>
					Restore stops {app.name}, keeps a safety copy of the current files, extracts the archive
					over the paths and starts the app again. If extraction fails, the safety copy is put back.
				</p>
			</div>
		</div>
	);
}
