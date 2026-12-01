import { useState } from "react";
import {
	AlertTriangle,
	Check,
	CircleAlert,
	CircleCheck,
	Copy,
	Shield,
	ShieldCheck,
	Trash2,
	TriangleAlert,
	X,
} from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useBackupPolicies } from "@/hooks/use-backups";
import {
	useCascadePreview,
	useContainerCascadePreviews,
	type ContainerCascadePreview,
	type VolumeCascadePreview,
	type ServerCascadePreview,
	type ResourceCount,
	type ResourceCountWithItems,
} from "@/hooks/use-cascade-preview";
import { useHasCapability } from "@/hooks/use-permissions";
import { compactNumber } from "@/lib/fleet";
import type { BackupPolicyRecord } from "@/types/pocketbase";

// ── Cascade option types ────────────────────────────

export interface ContainerCascadeOptions {
	remove_alerts: boolean;
	remove_volumes: boolean;
	remove_backups: boolean;
	remove_notification_logs: boolean;
}

export interface VolumeCascadeOptions {
	keep_backup_records: boolean;
}

// ── Props ────────────────────────────────────────────

interface BaseProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	entityName: string;
}

interface ContainerDialogProps extends BaseProps {
	entityType: "container";
	entityId: string;
	entityIds?: string[];
	onConfirm: (options: ContainerCascadeOptions) => void;
}

interface VolumeDialogProps extends BaseProps {
	entityType: "volume";
	entityId: string;
	onConfirm: (options: VolumeCascadeOptions) => void;
}

interface ServerDialogProps extends BaseProps {
	entityType: "server";
	entityId: string;
	onConfirm: () => void;
}

type CascadeDeleteDialogProps = ContainerDialogProps | VolumeDialogProps | ServerDialogProps;

const SYSTEMD_COMMANDS = [
	"sudo systemctl disable --now dockeeper-agent",
	"sudo rm -f /etc/systemd/system/dockeeper-agent.service \\",
	"  /usr/local/bin/dockeeper-agent",
	"sudo rm -rf /var/lib/dockeeper-agent",
];

const DOCKER_COMMANDS = ["docker rm -f dockeeper-agent", "docker volume rm dockeeper-agent-data"];

// ── Component ────────────────────────────────────────

export function CascadeDeleteDialog(props: CascadeDeleteDialogProps) {
	const { open, onOpenChange, entityId } = props;

	if (props.entityType === "server") {
		return (
			<Dialog open={open} onOpenChange={onOpenChange}>
				<ServerDeleteDialog key={entityId} {...props} />
			</Dialog>
		);
	}

	const dialogKey =
		props.entityType === "container" && props.entityIds && props.entityIds.length > 0
			? props.entityIds.join(",")
			: entityId;

	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<CascadeDialogContent key={dialogKey} {...props} />
		</AlertDialog>
	);
}

function ServerDeleteDialog({ entityId, entityName, onOpenChange, onConfirm }: ServerDialogProps) {
	const canViewBackups = useHasCapability("backups.view");
	const { data: preview, isLoading, isError, refetch } = useCascadePreview("server", entityId);
	const { data: policies } = useBackupPolicies(entityId, canViewBackups);

	const [typed, setTyped] = useState("");
	const [codeTab, setCodeTab] = useState<"systemd" | "docker">("systemd");
	const [copied, setCopied] = useState(false);

	const matches = typed === entityName;
	const commands = codeTab === "systemd" ? SYSTEMD_COMMANDS : DOCKER_COMMANDS;
	const canDelete = matches && !isLoading && !isError;

	function copyCommands() {
		void navigator.clipboard.writeText(commands.join("\n")).then(() => {
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		});
	}

	return (
		<DialogContent
			showCloseButton={false}
			className="max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] grid-cols-1 gap-[18px] overflow-y-auto overflow-x-hidden p-6 sm:max-w-[580px]"
		>
			<div className="flex items-start gap-3.5">
				<span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-destructive/12">
					<Trash2 className="size-[18px] text-destructive" />
				</span>
				<div className="flex flex-1 flex-col gap-1">
					<DialogTitle className="text-[18px] font-semibold">Delete {entityName}?</DialogTitle>
					<DialogDescription className="text-[13px] leading-[18px] text-subtle">
						Removes the server and its history from Dockeeper. Nothing on the host changes.
					</DialogDescription>
				</div>
				<Button
					variant="ghost"
					size="icon-sm"
					className="size-7"
					aria-label="Close"
					onClick={() => onOpenChange(false)}
				>
					<X className="size-4" />
				</Button>
			</div>

			<div className="flex flex-col gap-2">
				<span className="text-[13px] font-medium text-muted-foreground">What gets deleted</span>
				{isError ? (
					<div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-background p-4 text-center">
						<CircleAlert className="size-[18px] text-destructive" />
						<span className="text-[13px] font-semibold">Couldn't load the impact</span>
						<Button variant="secondary" size="sm" onClick={() => void refetch()}>
							Retry
						</Button>
					</div>
				) : isLoading || !preview ? (
					<div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
						{Array.from({ length: 12 }).map((_, index) => (
							<div key={index} className="bg-card px-3 py-2.5">
								<Skeleton className="h-3 w-16" />
							</div>
						))}
					</div>
				) : (
					<ImpactGrid preview={preview} />
				)}
			</div>

			<div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
				<CircleCheck className="size-[13px]" />
				{keptLine(policies, canViewBackups)}
			</div>

			<div className="flex flex-col gap-2.5 rounded-lg border border-warning/28 bg-warning/[0.08] p-3.5">
				<div className="flex items-start gap-2.5">
					<TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
					<div className="flex flex-1 flex-col gap-1">
						<span className="text-[13px] font-semibold">
							If the agent was installed, it keeps running on the host
						</span>
						<p className="text-[12px] leading-[17px] text-muted-foreground">
							It is rejected if it tries to enroll again with the global token. Remove it on the
							host first and add the host again with a new enrollment token.
						</p>
					</div>
				</div>

				<div className="min-w-0 overflow-hidden rounded-lg border border-border bg-background">
					<div className="flex h-[31.5px] items-center gap-1 border-b border-border px-2">
						<button
							type="button"
							aria-pressed={codeTab === "systemd"}
							onClick={() => setCodeTab("systemd")}
							className={`h-6 rounded-[5px] px-2 text-[12px] font-medium ${
								codeTab === "systemd" ? "bg-secondary text-foreground" : "text-subtle"
							}`}
						>
							systemd
						</button>
						<button
							type="button"
							aria-pressed={codeTab === "docker"}
							onClick={() => setCodeTab("docker")}
							className={`h-6 rounded-[5px] px-2 text-[12px] font-medium ${
								codeTab === "docker" ? "bg-secondary text-foreground" : "text-subtle"
							}`}
						>
							Docker
						</button>
						<span className="flex-1" />
						<button
							type="button"
							onClick={copyCommands}
							className="flex h-6 items-center gap-1.5 rounded-[5px] px-2 text-[12px] font-medium text-muted-foreground"
						>
							{copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
							{copied ? "Copied" : "Copy"}
						</button>
					</div>
					<pre className="flex w-full min-w-0 flex-col gap-1 overflow-x-auto p-2.5 px-3 font-mono text-[11px] leading-[17px] text-muted-foreground">
						{commands.map((command) => (
							<span key={command}>{command}</span>
						))}
					</pre>
				</div>
			</div>

			<div className="flex flex-col gap-1.5">
				<label className="text-[13px] text-muted-foreground" htmlFor="delete-server-confirm">
					Type <span className="font-mono font-semibold text-foreground">{entityName}</span> to
					confirm
				</label>
				<div className="relative">
					<Input
						id="delete-server-confirm"
						value={typed}
						onChange={(event) => setTyped(event.target.value)}
						className="h-9 pr-9"
					/>
					{matches && (
						<Check className="absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-primary" />
					)}
				</div>
			</div>

			<div className="flex flex-wrap items-center gap-2">
				<span className="flex items-center gap-1.5 text-[12px] text-subtle">
					<ShieldCheck className="size-[13px]" />
					<span className="font-mono">servers.manage</span>
				</span>
				<span className="flex-1" />
				<Button variant="ghost" className="h-9 px-3.5" onClick={() => onOpenChange(false)}>
					Cancel
				</Button>
				<Button
					variant="destructive"
					className="h-9 gap-2 px-3.5"
					disabled={!canDelete}
					onClick={onConfirm}
				>
					<Trash2 className="size-4" />
					Delete server
				</Button>
			</div>
		</DialogContent>
	);
}

function ImpactGrid({ preview }: { preview: ServerCascadePreview }) {
	const cells: { label: string; value: string }[] = [
		{ label: "containers", value: String(preview.impact.containers.deletable) },
		{ label: "volumes", value: String(preview.impact.volumes.deletable) },
		{ label: "images", value: String(preview.impact.images.deletable) },
		{ label: "networks", value: String(preview.impact.networks.deletable) },
		{ label: "compose stacks", value: String(preview.impact.compose_stacks.deletable) },
		{ label: "host apps", value: String(preview.impact.host_apps.deletable) },
		{
			label: "proxy routes",
			value: String(
				preview.impact.proxy_routes.deletable + preview.impact.traefik_routes.deletable,
			),
		},
		{ label: "health checks", value: String(preview.impact.health_checks.deletable) },
		{ label: "alert rules", value: String(preview.impact.alert_rules.deletable) },
		{ label: "backup policies", value: String(preview.impact.backup_policies.deletable) },
		{ label: "backup records", value: String(preview.impact.backup_records.deletable) },
		{ label: "metric samples", value: compactNumber(preview.impact.metrics_records.deletable) },
	];

	return (
		<div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
			{cells.map((cell) => (
				<div key={cell.label} className="flex items-center gap-1.5 bg-card px-3 py-2.5">
					<span className="font-mono text-[14px] font-semibold">{cell.value}</span>
					<span className="text-[12px] text-subtle">{cell.label}</span>
				</div>
			))}
		</div>
	);
}

function keptLine(policies: BackupPolicyRecord[] | undefined, canViewBackups: boolean): string {
	if (!canViewBackups || !policies || policies.length === 0) {
		return "Backup archives stay in their S3 bucket";
	}

	const buckets = new Set(
		policies.map((policy) => `${policy.s3_bucket ?? ""}\u0000${policy.s3_prefix ?? ""}`),
	);
	if (buckets.size > 1) return "Backup archives stay in their S3 buckets";

	const [bucket, prefix] = [...buckets][0].split("\u0000");
	if (!bucket) return "Backup archives stay in their S3 bucket";
	return `Backup archives stay in s3://${bucket}${prefix ? `/${prefix}` : ""}`;
}

function CascadeDialogContent(props: ContainerDialogProps | VolumeDialogProps) {
	const { entityType, entityId, entityName } = props;
	const entityIds = props.entityType === "container" ? props.entityIds : undefined;
	const isBulkContainers = entityType === "container" && !!entityIds && entityIds.length > 1;

	const singleQuery = useCascadePreview(entityType, isBulkContainers ? "" : entityId);
	const bulkQuery = useContainerCascadePreviews(entityIds ?? [], isBulkContainers);
	const preview = isBulkContainers ? bulkQuery.data : singleQuery.data;
	const isLoading = isBulkContainers ? bulkQuery.isLoading : singleQuery.isLoading;
	const isError = isBulkContainers ? bulkQuery.isError : singleQuery.isError;
	const retry = isBulkContainers ? bulkQuery.refetch : singleQuery.refetch;

	// Container cascade options (defaults from spec: remove_alerts = true)
	const [removeAlerts, setRemoveAlerts] = useState(true);
	const [removeVolumes, setRemoveVolumes] = useState(false);
	const [removeBackups, setRemoveBackups] = useState(false);
	const [removeNotifications, setRemoveNotifications] = useState(false);

	// Volume cascade option
	const [keepBackupRecords, setKeepBackupRecords] = useState(true);

	function handleConfirm() {
		if (props.entityType === "container") {
			props.onConfirm({
				remove_alerts: removeAlerts,
				remove_volumes: removeVolumes,
				remove_backups: removeBackups,
				remove_notification_logs: removeNotifications,
			});
		} else {
			props.onConfirm({ keep_backup_records: keepBackupRecords });
		}
	}

	const titleMap: Record<"container" | "volume", string> = {
		container: "Remove container",
		volume: "Remove volume",
	};

	return (
		<AlertDialogContent>
			<AlertDialogHeader>
				<AlertDialogTitle className="flex items-center gap-2">
					<AlertTriangle className="h-5 w-5 text-destructive" />
					{titleMap[entityType]}
				</AlertDialogTitle>
				<AlertDialogDescription asChild>
					<div className="space-y-3">
						<p>
							This will permanently remove{" "}
							<span className="font-mono font-semibold">{entityName}</span>.
						</p>

						{isLoading ? (
							<PreviewSkeleton />
						) : isError ? (
							<div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
								<span>Couldn&apos;t load removal impact.</span>
								<Button variant="outline" size="sm" onClick={() => void retry()}>
									Retry
								</Button>
							</div>
						) : preview ? (
							<ImpactPreview entityType={entityType} preview={preview} />
						) : null}

						{/* Cascade options */}
						{entityType === "container" && !isLoading && preview && (
							<ContainerOptions
								preview={preview as ContainerCascadePreview}
								removeAlerts={removeAlerts}
								setRemoveAlerts={setRemoveAlerts}
								removeVolumes={removeVolumes}
								setRemoveVolumes={setRemoveVolumes}
								removeBackups={removeBackups}
								setRemoveBackups={setRemoveBackups}
								removeNotifications={removeNotifications}
								setRemoveNotifications={setRemoveNotifications}
							/>
						)}

						{entityType === "volume" && !isLoading && preview && (
							<VolumeOptions
								preview={preview as VolumeCascadePreview}
								keepBackupRecords={keepBackupRecords}
								setKeepBackupRecords={setKeepBackupRecords}
							/>
						)}
					</div>
				</AlertDialogDescription>
			</AlertDialogHeader>
			<AlertDialogFooter>
				<AlertDialogCancel>Cancel</AlertDialogCancel>
				<AlertDialogAction
					onClick={handleConfirm}
					variant="destructive"
					disabled={isLoading || isError}
				>
					Remove
				</AlertDialogAction>
			</AlertDialogFooter>
		</AlertDialogContent>
	);
}

// ── Subcomponents ────────────────────────────────────

function PreviewSkeleton() {
	return (
		<div className="space-y-2 rounded-md border p-3">
			<Skeleton className="h-4 w-32" />
			<Skeleton className="h-3 w-48" />
			<Skeleton className="h-3 w-40" />
			<Skeleton className="h-3 w-36" />
		</div>
	);
}

function ImpactPreview({
	entityType,
	preview,
}: {
	entityType: "container" | "volume";
	preview: ContainerCascadePreview | VolumeCascadePreview;
}) {
	const impactRows: { label: string; count: ResourceCount | ResourceCountWithItems }[] = [];

	if (entityType === "container") {
		const p = preview as ContainerCascadePreview;
		if (p.impact.alert_rules.deletable > 0 || p.impact.alert_rules.protected > 0)
			impactRows.push({ label: "Alert rules", count: p.impact.alert_rules });
		if (p.impact.volumes.deletable > 0 || p.impact.volumes.protected > 0)
			impactRows.push({ label: "Volumes", count: p.impact.volumes });
		if (p.impact.notification_logs.deletable > 0)
			impactRows.push({ label: "Notification logs", count: p.impact.notification_logs });
		if (p.impact.backup_policies.deletable > 0)
			impactRows.push({ label: "Backup policies", count: p.impact.backup_policies });
		if (p.impact.terminal_sessions.deletable > 0)
			impactRows.push({ label: "Terminal sessions", count: p.impact.terminal_sessions });
		if (p.impact.metrics_records.deletable > 0)
			impactRows.push({ label: "Metrics records", count: p.impact.metrics_records });
	} else {
		const p = preview as VolumeCascadePreview;
		if (p.impact.backup_policies.deletable > 0)
			impactRows.push({ label: "Backup policies", count: p.impact.backup_policies });
		if (p.impact.backup_records.deletable > 0)
			impactRows.push({ label: "Backup records", count: p.impact.backup_records });
	}

	// Volume in_use_by
	const volumeInUseBy =
		entityType === "volume" ? ((preview as VolumeCascadePreview).in_use_by ?? []) : [];

	if (impactRows.length === 0 && volumeInUseBy.length === 0) return null;

	return (
		<div className="rounded-md border bg-muted/30 p-3">
			<p className="mb-2 text-xs font-medium text-foreground">Impact summary</p>
			<div className="space-y-1">
				{impactRows.map(({ label, count }) => (
					<div key={label} className="flex items-center justify-between text-xs">
						<span>{label}</span>
						<div className="flex items-center gap-1.5">
							{count.deletable > 0 && (
								<span className="text-destructive">{count.deletable} to delete</span>
							)}
							{count.protected > 0 && (
								<Badge variant="outline" className="h-5 text-[10px] gap-1">
									<Shield className="h-3 w-3" />
									{count.protected} protected
								</Badge>
							)}
						</div>
					</div>
				))}

				{/* Volume-specific: protected items with reason */}
				{entityType === "container" && isVolumePreview(preview) && (
					<VolumeItems preview={preview as ContainerCascadePreview} />
				)}

				{/* Volume in_use_by containers */}
				{volumeInUseBy.length > 0 && (
					<div className="mt-2 rounded border border-warning/30 bg-warning/10 px-2 py-1.5 text-xs">
						<span className="font-medium">In use by:</span> {volumeInUseBy.join(", ")}
					</div>
				)}
			</div>
		</div>
	);
}

function isVolumePreview(
	preview: ContainerCascadePreview | VolumeCascadePreview,
): preview is ContainerCascadePreview {
	return "volumes" in (preview as ContainerCascadePreview).impact;
}

function VolumeItems({ preview }: { preview: ContainerCascadePreview }) {
	const items = preview.impact.volumes.items;
	if (!items || items.length === 0) return null;

	return (
		<div className="mt-1.5 space-y-1 pl-1">
			{items.map((item) => (
				<div key={item.id} className="flex items-center gap-2 text-[11px]">
					<span className="font-mono">{item.name}</span>
					{item.eligible ? (
						<Badge variant="destructive" className="h-4 text-[9px]">
							Will delete
						</Badge>
					) : (
						<Badge variant="outline" className="h-4 text-[9px] gap-1">
							<Shield className="h-2.5 w-2.5" />
							In use
						</Badge>
					)}
					{item.reason && <span className="text-muted-foreground">{item.reason}</span>}
				</div>
			))}
		</div>
	);
}

function ContainerOptions({
	preview,
	removeAlerts,
	setRemoveAlerts,
	removeVolumes,
	setRemoveVolumes,
	removeBackups,
	setRemoveBackups,
	removeNotifications,
	setRemoveNotifications,
}: {
	preview: ContainerCascadePreview;
	removeAlerts: boolean;
	setRemoveAlerts: (v: boolean) => void;
	removeVolumes: boolean;
	setRemoveVolumes: (v: boolean) => void;
	removeBackups: boolean;
	setRemoveBackups: (v: boolean) => void;
	removeNotifications: boolean;
	setRemoveNotifications: (v: boolean) => void;
}) {
	const hasAlerts = preview.impact.alert_rules.deletable > 0;
	const hasVolumes = preview.impact.volumes.deletable > 0;
	const hasBackups = preview.impact.backup_policies.deletable > 0;
	const hasNotifications = preview.impact.notification_logs.deletable > 0;

	if (!hasAlerts && !hasVolumes && !hasBackups && !hasNotifications) return null;

	return (
		<div className="space-y-2.5 rounded-md border p-3">
			<p className="text-xs font-medium text-foreground">Cascade options</p>
			{hasAlerts && (
				<CascadeCheckbox
					id="remove-alerts"
					checked={removeAlerts}
					onCheckedChange={setRemoveAlerts}
					label="Delete alert rules"
					count={preview.impact.alert_rules.deletable}
				/>
			)}
			{hasVolumes && (
				<CascadeCheckbox
					id="remove-volumes"
					checked={removeVolumes}
					onCheckedChange={setRemoveVolumes}
					label="Remove exclusive volumes from host"
					count={preview.impact.volumes.deletable}
				/>
			)}
			{hasBackups && (
				<CascadeCheckbox
					id="remove-backups"
					checked={removeBackups}
					onCheckedChange={setRemoveBackups}
					label="Delete backup data for removed volumes"
					count={preview.impact.backup_policies.deletable}
				/>
			)}
			{hasNotifications && (
				<CascadeCheckbox
					id="remove-notifications"
					checked={removeNotifications}
					onCheckedChange={setRemoveNotifications}
					label="Delete notification logs"
					count={preview.impact.notification_logs.deletable}
				/>
			)}
		</div>
	);
}

function VolumeOptions({
	preview,
	keepBackupRecords,
	setKeepBackupRecords,
}: {
	preview: VolumeCascadePreview;
	keepBackupRecords: boolean;
	setKeepBackupRecords: (v: boolean) => void;
}) {
	const hasBackups = preview.impact.backup_records.deletable > 0;
	if (!hasBackups) return null;

	return (
		<div className="space-y-2.5 rounded-md border p-3">
			<p className="text-xs font-medium text-foreground">Cascade options</p>
			<CascadeCheckbox
				id="keep-backups"
				checked={keepBackupRecords}
				onCheckedChange={setKeepBackupRecords}
				label="Preserve backup records (detach from policy)"
				count={preview.impact.backup_records.deletable}
			/>
		</div>
	);
}

function CascadeCheckbox({
	id,
	checked,
	onCheckedChange,
	label,
	count,
}: {
	id: string;
	checked: boolean;
	onCheckedChange: (v: boolean) => void;
	label: string;
	count: number;
}) {
	return (
		<div className="flex items-center gap-2">
			<Checkbox id={id} checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} />
			<label htmlFor={id} className="text-xs cursor-pointer select-none">
				{label}
				{count > 0 && <span className="ml-1 text-muted-foreground">({count})</span>}
			</label>
		</div>
	);
}
