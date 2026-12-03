import { useState } from "react";
import {
	Check,
	CircleAlert,
	CircleCheck,
	Copy,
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
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useReturnFocus } from "@/hooks/use-return-focus";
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
	type ResourceCountWithItems,
} from "@/hooks/use-cascade-preview";
import { useHasCapability } from "@/hooks/use-permissions";
import { compactNumber } from "@/lib/fleet";
import { cn } from "@/lib/utils";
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

export interface RemoveContainerItem {
	id: string;
	name: string;
	serverName?: string;
	status?: string;
}

interface ContainerDialogProps extends BaseProps {
	entityType: "container";
	entityId: string;
	entityIds?: string[];
	serverName?: string;
	items?: RemoveContainerItem[];
	onConfirm: (options: ContainerCascadeOptions) => void;
}

interface VolumeDialogProps extends BaseProps {
	entityType: "volume";
	entityId: string;
	serverName?: string;
	anonymous?: boolean;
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
					className="size-7 text-subtle"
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

function volumeRowContent(
	volumes: ResourceCountWithItems | undefined,
	removeVolumes: boolean,
	summarize: boolean,
): React.ReactNode {
	const items = volumes?.items ?? [];
	const fate = removeVolumes ? "will be removed" : "kept";
	if (items.length > 0 && !summarize) {
		return (
			<div className="flex flex-col gap-1">
				{items.map((item) => (
					<div key={item.id}>
						<span className="font-mono break-all">{item.name}</span>
						<span className="text-subtle">
							{" · "}
							{item.eligible ? `exclusive, ${fate}` : `${item.reason || "in use"}, kept`}
						</span>
					</div>
				))}
			</div>
		);
	}
	const deletable = volumes?.deletable ?? 0;
	const protectedCount = volumes?.protected ?? 0;
	const parts: string[] = [];
	if (deletable > 0) parts.push(`${deletable} exclusive · ${fate}`);
	if (protectedCount > 0) parts.push(`${protectedCount} in use · kept`);
	return parts.join(" · ");
}

interface ImpactRowData {
	label: string;
	content: React.ReactNode;
}

function containerImpactRows(
	preview: ContainerCascadePreview,
	removeVolumes: boolean,
	summarizeVolumes: boolean,
): ImpactRowData[] {
	const { impact } = preview;
	const rows: ImpactRowData[] = [];
	const alerts = impact.alert_rules;
	if ((alerts?.deletable ?? 0) > 0 || (alerts?.protected ?? 0) > 0) {
		rows.push({
			label: "Alert rules",
			content:
				(alerts?.protected ?? 0) > 0
					? `${alerts?.deletable ?? 0} to delete · ${alerts?.protected} protected`
					: `${alerts?.deletable} to delete`,
		});
	}
	const volumes = impact.volumes;
	if (
		(volumes?.deletable ?? 0) > 0 ||
		(volumes?.protected ?? 0) > 0 ||
		(volumes?.items ?? []).length > 0
	) {
		rows.push({
			label: "Volumes",
			content: volumeRowContent(volumes, removeVolumes, summarizeVolumes),
		});
	}
	if ((impact.backup_policies?.deletable ?? 0) > 0) {
		rows.push({
			label: "Backup policies",
			content: `${impact.backup_policies.deletable} to delete`,
		});
	}
	if ((impact.terminal_sessions?.deletable ?? 0) > 0) {
		rows.push({
			label: "Terminal sessions",
			content: `${impact.terminal_sessions.deletable} to delete`,
		});
	}
	if ((impact.metrics_records?.deletable ?? 0) > 0) {
		rows.push({
			label: "Metrics records",
			content: `${impact.metrics_records.deletable.toLocaleString("en-US")} to delete`,
		});
	}
	if ((impact.notification_logs?.deletable ?? 0) > 0) {
		rows.push({ label: "Notification logs", content: `${impact.notification_logs.deletable}` });
	}
	return rows;
}

function volumeImpactRows(preview: VolumeCascadePreview): ImpactRowData[] {
	const inUseBy = preview.in_use_by ?? [];
	const count = (value: number | undefined) => (value ? String(value) : "None");
	return [
		{ label: "Used by", content: inUseBy.length > 0 ? inUseBy.join(", ") : "No containers" },
		{ label: "Backup policies", content: count(preview.impact.backup_policies?.deletable) },
		{ label: "Backup records", content: count(preview.impact.backup_records?.deletable) },
	];
}

function ImpactTable({ rows }: { rows: ImpactRowData[] }) {
	if (rows.length === 0) return null;
	return (
		<div className="flex flex-col overflow-hidden rounded-lg border border-border">
			{rows.map(({ label, content }) => (
				<div
					key={label}
					className="flex min-h-8 items-start gap-2.5 border-t border-border px-3 py-1.5 first:border-t-0"
				>
					<span className="w-[112px] shrink-0 text-xs text-muted-foreground">{label}</span>
					<div className="min-w-0 flex-1 text-xs break-words text-foreground">{content}</div>
				</div>
			))}
		</div>
	);
}

function ImpactSkeleton() {
	return (
		<div className="flex flex-col gap-2 rounded-lg border border-border p-3">
			<Skeleton className="h-3 w-32" />
			<Skeleton className="h-3 w-48" />
			<Skeleton className="h-3 w-40" />
		</div>
	);
}

function OptionRow({
	id,
	checked,
	onCheckedChange,
	label,
	count,
	disabled,
}: {
	id: string;
	checked: boolean;
	onCheckedChange: (value: boolean) => void;
	label: string;
	count: number;
	disabled: boolean;
}) {
	return (
		<div
			data-slot="option-row"
			className={cn("flex items-center gap-2.5", disabled && "opacity-45")}
		>
			<Checkbox
				id={id}
				className="disabled:opacity-100"
				checked={checked && !disabled}
				disabled={disabled}
				onCheckedChange={(value) => onCheckedChange(value === true)}
			/>
			<label
				htmlFor={id}
				className={cn(
					"min-w-0 flex-1 text-xs break-words select-none",
					disabled ? "cursor-not-allowed" : "cursor-pointer",
				)}
			>
				{label}
				{!disabled && count > 0 ? ` (${count})` : ""}
			</label>
		</div>
	);
}

function removeSubtitle(
	props: ContainerDialogProps | VolumeDialogProps,
	isBulkContainers: boolean,
): string | undefined {
	if (props.entityType === "volume") {
		const kind = `${props.anonymous ? "Anonymous" : "Named"} volume`;
		return props.serverName ? `${kind} · ${props.serverName}` : kind;
	}
	if (isBulkContainers) {
		const names = Array.from(
			new Set((props.items ?? []).map((item) => item.serverName).filter(Boolean)),
		);
		return names.length > 0 ? names.join(" · ") : undefined;
	}
	return props.serverName;
}

function CascadeDialogContent(props: ContainerDialogProps | VolumeDialogProps) {
	const { entityType, entityId, entityName, onOpenChange } = props;
	const returnFocus = useReturnFocus();
	const entityIds = props.entityType === "container" ? props.entityIds : undefined;
	const items = props.entityType === "container" ? (props.items ?? []) : [];
	const isBulkContainers = entityType === "container" && !!entityIds && entityIds.length > 1;

	const singleQuery = useCascadePreview(entityType, isBulkContainers ? "" : entityId);
	const bulkQuery = useContainerCascadePreviews(entityIds ?? [], isBulkContainers);
	const preview = isBulkContainers ? bulkQuery.data : singleQuery.data;
	const isLoading = isBulkContainers ? bulkQuery.isLoading : singleQuery.isLoading;
	const isError = isBulkContainers ? bulkQuery.isError : singleQuery.isError;
	const retry = isBulkContainers ? bulkQuery.refetch : singleQuery.refetch;

	const [removeAlerts, setRemoveAlerts] = useState(true);
	const [removeVolumes, setRemoveVolumes] = useState(false);
	const [removeBackups, setRemoveBackups] = useState(false);
	const [removeNotifications, setRemoveNotifications] = useState(false);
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

	const bulkCount = entityIds?.length ?? 0;
	const title = isBulkContainers ? `Remove ${bulkCount} containers?` : `Remove ${entityName}?`;
	const subtitle = removeSubtitle(props, isBulkContainers);
	const confirmLabel = isBulkContainers
		? `Remove ${bulkCount}`
		: entityType === "container"
			? "Remove container"
			: "Remove volume";

	const containerPreview =
		entityType === "container" && preview ? (preview as ContainerCascadePreview) : null;
	const volumePreview =
		entityType === "volume" && preview ? (preview as VolumeCascadePreview) : null;

	const impactRows = containerPreview
		? containerImpactRows(containerPreview, removeVolumes, isBulkContainers)
		: volumePreview
			? volumeImpactRows(volumePreview)
			: [];

	const hasAlerts = (containerPreview?.impact.alert_rules?.deletable ?? 0) > 0;
	const hasVolumes = (containerPreview?.impact.volumes?.deletable ?? 0) > 0;
	const hasBackups = (containerPreview?.impact.backup_policies?.deletable ?? 0) > 0;
	const hasNotifications = (containerPreview?.impact.notification_logs?.deletable ?? 0) > 0;
	const showContainerOptions = hasAlerts || hasVolumes || hasBackups || hasNotifications;
	const backupRecords = volumePreview?.impact.backup_records?.deletable ?? 0;

	return (
		<AlertDialogContent
			className="max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] grid-cols-1 gap-4 overflow-x-hidden overflow-y-auto p-[22px] sm:max-w-[420px]"
			onCloseAutoFocus={returnFocus.onCloseAutoFocus}
		>
			{returnFocus.probe}
			<div className="flex items-center gap-3">
				<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-destructive/12">
					<Trash2 className="size-4 text-destructive" />
				</span>
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<AlertDialogTitle className="text-[17px] leading-snug font-semibold break-words">
						{title}
					</AlertDialogTitle>
					<AlertDialogDescription className={cn("text-xs text-subtle", !subtitle && "sr-only")}>
						{subtitle ?? `Permanently removes ${entityName}`}
					</AlertDialogDescription>
				</div>
				<Button
					variant="ghost"
					size="icon-sm"
					className="size-7 shrink-0 text-subtle"
					aria-label="Close"
					onClick={() => onOpenChange(false)}
				>
					<X className="size-4" />
				</Button>
			</div>

			{isBulkContainers && items.length > 0 ? (
				<ul
					aria-label="Containers to remove"
					className="flex max-h-44 flex-col overflow-x-hidden overflow-y-auto rounded-lg border border-border"
				>
					{items.map((item) => (
						<li
							key={item.id}
							className="flex flex-col gap-0.5 border-t border-border px-3 py-[9px] first:border-t-0"
						>
							<span className="text-[13px] font-medium break-all">{item.name}</span>
							<span className="text-xs text-subtle">
								{[item.serverName, item.status].filter(Boolean).join(" · ")}
							</span>
						</li>
					))}
				</ul>
			) : null}

			{isLoading ? (
				<ImpactSkeleton />
			) : isError ? (
				<div className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
					<span>Couldn&apos;t load removal impact.</span>
					<Button variant="outline" size="sm" onClick={() => void retry()}>
						Retry
					</Button>
				</div>
			) : (
				<ImpactTable rows={impactRows} />
			)}

			{!isLoading && !isError && containerPreview && impactRows.length === 0 ? (
				<p className="text-[13px] leading-5 text-muted-foreground">
					{isBulkContainers
						? "Docker removes these containers. Nothing else is attached to them."
						: "Docker removes the container. Nothing else is attached to it."}
				</p>
			) : null}

			{containerPreview && showContainerOptions ? (
				<div className="flex flex-col gap-2">
					<OptionRow
						id="remove-alerts"
						checked={removeAlerts}
						onCheckedChange={setRemoveAlerts}
						label="Delete alert rules"
						count={containerPreview.impact.alert_rules?.deletable ?? 0}
						disabled={!hasAlerts}
					/>
					<OptionRow
						id="remove-volumes"
						checked={removeVolumes}
						onCheckedChange={setRemoveVolumes}
						label="Remove exclusive volumes from host"
						count={containerPreview.impact.volumes?.deletable ?? 0}
						disabled={!hasVolumes}
					/>
					<OptionRow
						id="remove-backups"
						checked={removeBackups}
						onCheckedChange={setRemoveBackups}
						label="Delete backup data for removed volumes"
						count={containerPreview.impact.backup_policies?.deletable ?? 0}
						disabled={!hasBackups}
					/>
					<OptionRow
						id="remove-notifications"
						checked={removeNotifications}
						onCheckedChange={setRemoveNotifications}
						label="Delete notification logs"
						count={containerPreview.impact.notification_logs?.deletable ?? 0}
						disabled={!hasNotifications}
					/>
				</div>
			) : null}

			{volumePreview ? (
				<p className="text-[13px] leading-5 text-muted-foreground">
					Docker deletes the volume and the data in it from the host. This can&apos;t be undone.
				</p>
			) : null}

			{volumePreview && backupRecords > 0 ? (
				<div className="flex flex-col gap-2">
					<OptionRow
						id="keep-backups"
						checked={keepBackupRecords}
						onCheckedChange={setKeepBackupRecords}
						label="Keep backup records (detach from policy)"
						count={0}
						disabled={false}
					/>
				</div>
			) : null}

			<AlertDialogFooter className="flex-row justify-end gap-2 pt-1">
				<AlertDialogCancel variant="ghost">Cancel</AlertDialogCancel>
				<AlertDialogAction
					onClick={handleConfirm}
					variant="destructive"
					className="has-[>svg]:px-3.5"
					disabled={isLoading || isError}
				>
					<Trash2 />
					{confirmLabel}
				</AlertDialogAction>
			</AlertDialogFooter>
		</AlertDialogContent>
	);
}
