import { useState } from "react";
import { ArchiveRestore, Check, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useRestoreBackup } from "@/hooks/use-backups";
import { formatBytes, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BackupPolicyRecord, BackupRecordRecord, HostAppRecord } from "@/types/pocketbase";

interface AppRestoreDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	app: HostAppRecord;
	serverName: string;
	serverOnline: boolean;
	canManageBackups: boolean;
	policy?: BackupPolicyRecord;
	records: BackupRecordRecord[];
	initialRecordId?: string;
}

function durationLabel(startedAt: string, completedAt: string): string {
	if (!startedAt || !completedAt) return "";
	const s = new Date(startedAt.includes(" ") ? startedAt.replace(" ", "T") : startedAt).getTime();
	const c = new Date(
		completedAt.includes(" ") ? completedAt.replace(" ", "T") : completedAt,
	).getTime();
	if (Number.isNaN(s) || Number.isNaN(c) || c < s) return "";
	const secs = Math.max(1, Math.round((c - s) / 1000));
	return `${secs} s`;
}

export function AppRestoreDialog({
	open,
	onOpenChange,
	app,
	serverName,
	serverOnline,
	canManageBackups,
	policy,
	records,
	initialRecordId,
}: AppRestoreDialogProps) {
	const restoreMut = useRestoreBackup();
	const successfulRecords = records.filter((r) => r.status === "success");
	const defaultRecordId =
		initialRecordId && successfulRecords.some((r) => r.id === initialRecordId)
			? initialRecordId
			: (successfulRecords[0]?.id ?? "");

	const [selectedRecordId, setSelectedRecordId] = useState(defaultRecordId);
	const [confirmText, setConfirmText] = useState("");

	const sourceLabel = app.source === "pm2" ? "PM2" : app.source;
	const pathsLabel = policy?.paths?.length ? policy.paths.join(", ") : app.cwd || "configured paths";
	const confirmed = confirmText === app.name;
	const canSubmit =
		canManageBackups &&
		serverOnline &&
		confirmed &&
		!!selectedRecordId &&
		!restoreMut.isPending;

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		if (!canSubmit) return;
		restoreMut.mutate(selectedRecordId, {
			onSuccess: () => onOpenChange(false),
		});
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[520px] gap-4 p-5">
				<DialogHeader className="flex-row items-start gap-3 space-y-0">
					<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
						<ArchiveRestore className="h-4 w-4" />
					</div>
					<div className="min-w-0 flex-1 space-y-1 text-left">
						<DialogTitle className="text-base font-semibold">Restore {app.name}?</DialogTitle>
						<DialogDescription className="truncate text-xs text-muted-foreground">
							{sourceLabel} app on {serverName} · {pathsLabel}
						</DialogDescription>
					</div>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="space-y-4">
					<div className="space-y-1.5">
						<Label htmlFor="restore-backup-point" className="text-xs font-medium">
							Backup point
						</Label>
						<Select value={selectedRecordId} onValueChange={setSelectedRecordId}>
							<SelectTrigger id="restore-backup-point" className="w-full">
								<SelectValue placeholder="Select a successful backup run..." />
							</SelectTrigger>
							<SelectContent>
								{successfulRecords.map((rec) => {
									const took = durationLabel(rec.started_at, rec.completed_at);
									return (
										<SelectItem key={rec.id} value={rec.id}>
											<span className="inline-flex items-center gap-2">
												<CheckCircle2 className="h-3.5 w-3.5 text-primary" />
												<span>{relativeTime(rec.started_at)}</span>
												<span className="font-mono text-xs text-muted-foreground">
													{formatBytes(rec.size)}
													{took ? ` · took ${took}` : ""}
												</span>
											</span>
										</SelectItem>
									);
								})}
							</SelectContent>
						</Select>
						<p className="text-[11px] text-muted-foreground">
							Only successful runs can be restored · {successfulRecords.length} within retention
						</p>
					</div>

					<div className="flex items-start gap-2.5 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-xs">
						<Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
						<div className="space-y-0.5">
							<p className="font-medium text-foreground">
								{app.name} goes down for a few seconds
							</p>
							<p className="text-muted-foreground">
								The agent stops it to write the files and starts it again.
								{app.ports?.length
									? ` Requests to port ${app.ports[0]} fail in between.`
									: ""}
							</p>
						</div>
					</div>

					<div className="space-y-2.5">
						<p className="text-xs font-medium text-muted-foreground">What the agent does</p>
						<ol className="space-y-2 text-xs">
							<li className="flex items-start gap-2.5">
								<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary font-mono text-[11px] font-semibold text-muted-foreground">
									1
								</span>
								<div>
									<p className="font-medium text-foreground">Keeps a safety copy</p>
									<p className="text-muted-foreground">
										Archives the current files under {pathsLabel} on the host.
									</p>
								</div>
							</li>
							<li className="flex items-start gap-2.5">
								<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary font-mono text-[11px] font-semibold text-muted-foreground">
									2
								</span>
								<div>
									<p className="font-medium text-foreground">
										Stops {app.name} and extracts the backup
									</p>
									<p className="text-muted-foreground">
										Downloads it from S3 and writes it over the paths. Files that only exist now are
										kept.
									</p>
								</div>
							</li>
							<li className="flex items-start gap-2.5">
								<span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-secondary font-mono text-[11px] font-semibold text-muted-foreground">
									3
								</span>
								<div>
									<p className="font-medium text-foreground">Starts {app.name} again</p>
									<p className="text-muted-foreground">
										If extraction fails, the safety copy goes back first. You get a notification
										either way.
									</p>
								</div>
							</li>
						</ol>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="restore-confirm-input" className="text-xs font-medium">
							Type <span className="font-mono font-semibold text-foreground">{app.name}</span> to
							confirm
						</Label>
						<div className="relative">
							<Input
								id="restore-confirm-input"
								value={confirmText}
								onChange={(e) => setConfirmText(e.target.value)}
								placeholder={app.name}
								className={cn(
									"pr-8 font-mono text-sm",
									confirmed && "border-primary/60 focus-visible:ring-primary/30",
								)}
							/>
							{confirmed ? (
								<Check className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
							) : null}
						</div>
					</div>

					<DialogFooter className="flex-row items-center justify-between gap-2 pt-1 sm:justify-between">
						<div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
							<ShieldCheck className="h-3.5 w-3.5" />
							<span>
								{!canManageBackups
									? "missing backups.manage"
									: !serverOnline
										? "backups.manage · server offline"
										: "backups.manage · server online"}
							</span>
						</div>
						<div className="flex items-center gap-2">
							<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button type="submit" variant="destructive" disabled={!canSubmit}>
								<ArchiveRestore className="mr-1.5 h-4 w-4" />
								Restore {app.name}
							</Button>
						</div>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
