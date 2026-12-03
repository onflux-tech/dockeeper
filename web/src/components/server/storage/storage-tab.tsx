import { useState } from "react";
import { History } from "lucide-react";
import { PolicyDialog } from "@/components/backups/policy-dialog";
import { CascadeDeleteDialog } from "@/components/cascade-delete-dialog";
import { InspectVolumeDialog } from "@/components/volumes/inspect-volume-dialog";
import { useTriggerBackup } from "@/hooks/use-backups";
import type { ImageListItem } from "@/hooks/use-images";
import { useHasCapability } from "@/hooks/use-permissions";
import type { ServerDisk } from "@/hooks/use-server-resources";
import { useRemoveVolume } from "@/hooks/use-volumes";
import { clockFromDate } from "@/lib/format";
import { imageTotals } from "@/lib/image-view";
import {
	isAnonymousVolume,
	volumeDisplayName,
	volumeRows,
	type VolumeRow,
} from "@/lib/storage-view";
import { useCleanupStore } from "@/stores/cleanup-store";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	HostAppRecord,
	ServerContainer,
	ServerRecord,
	VolumeRecord,
} from "@/types/pocketbase";
import { DiskStrip } from "./disk-strip";
import { ImagesPanel } from "./images-panel";
import { VolumesPanel } from "./volumes-panel";

interface StorageTabProps {
	server: ServerRecord;
	volumes: VolumeRecord[];
	images: ImageListItem[];
	containers: ServerContainer[] | null;
	policies: BackupPolicyRecord[];
	records: BackupRecordRecord[] | null;
	backupsNote?: string;
	notice?: string;
	diskFailed?: boolean;
	disk: ServerDisk | undefined;
	hostApps: HostAppRecord[];
	isOffline: boolean;
	volumesError?: string | null;
	imagesError?: string | null;
	onRetry?: () => void;
	onNewVolume: () => void;
}

export function StorageTab({
	server,
	volumes,
	images,
	containers,
	policies,
	records,
	backupsNote,
	notice,
	diskFailed,
	disk,
	hostApps,
	isOffline,
	volumesError,
	imagesError,
	onRetry,
	onNewVolume,
}: StorageTabProps) {
	const canViewVolumes = useHasCapability("volumes.view");
	const canManageVolumes = useHasCapability("volumes.manage");
	const canViewImages = useHasCapability("images.view");
	const canManageImages = useHasCapability("images.manage");
	const canManageBackups = useHasCapability("backups.manage");
	const trigger = useTriggerBackup();
	const remove = useRemoveVolume();
	const openReview = useCleanupStore((state) => state.openReview);
	const [inspecting, setInspecting] = useState<VolumeRecord | null>(null);
	const [removing, setRemoving] = useState<VolumeRow | null>(null);
	const [backupVolume, setBackupVolume] = useState<string | null>(null);

	const rows = volumeRows(volumes, containers, policies, records, backupsNote);
	const online = !isOffline;
	const unused =
		canViewImages && !imagesError
			? {
					...imageTotals(images).unused,
					volumes: canViewVolumes ? rows.filter((row) => !row.used).length : 0,
				}
			: null;
	const clock = clockFromDate(server.last_seen);

	return (
		<div className="flex flex-col gap-5">
			{isOffline ? (
				<div className="flex items-center gap-2 rounded-[10px] border border-warning/20 bg-warning/8 px-3 py-2 text-xs leading-[normal] text-muted-foreground">
					<History className="size-[13px] shrink-0 text-warning" aria-hidden />
					<span>{clock ? `Sizes and usage as of ${clock}` : "Sizes and usage"}</span>
				</div>
			) : null}

			<DiskStrip
				disk={disk}
				failed={diskFailed}
				onRetry={onRetry}
				unused={unused}
				onReview={
					online && (canManageImages || canManageVolumes) ? () => openReview(server.id) : undefined
				}
			/>

			<div className="flex flex-col gap-5 xl:flex-row xl:items-start">
				{canViewVolumes ? (
					<div className="min-w-0 flex-1">
						<VolumesPanel
							rows={rows}
							stale={isOffline}
							error={volumesError}
							notice={notice}
							onRetry={onRetry}
							onNewVolume={online && canManageVolumes ? onNewVolume : undefined}
							onAddBackup={online && canManageBackups ? setBackupVolume : undefined}
							onRetryBackup={
								online && canManageBackups ? (policyID) => trigger.mutate(policyID) : undefined
							}
							onInspect={online ? (row) => setInspecting(row.volume) : undefined}
							onRemove={online && canManageVolumes ? setRemoving : undefined}
						/>
					</div>
				) : null}
				{canViewImages ? (
					<ImagesPanel
						server={server}
						images={images}
						canManage={canManageImages}
						isOffline={isOffline}
						error={imagesError}
						onRetry={onRetry}
					/>
				) : null}
			</div>

			{inspecting ? (
				<InspectVolumeDialog
					volume={inspecting}
					serverName={server.name}
					onClose={() => setInspecting(null)}
				/>
			) : null}
			{removing ? (
				<CascadeDeleteDialog
					open
					onOpenChange={(open) => (open ? undefined : setRemoving(null))}
					entityType="volume"
					entityId={removing.volume.id}
					entityName={volumeDisplayName(removing.volume)}
					serverName={server.name}
					anonymous={isAnonymousVolume(removing.volume)}
					onConfirm={(cascadeOptions) => {
						remove.mutate({ id: removing.volume.id, cascade_options: cascadeOptions });
						setRemoving(null);
					}}
				/>
			) : null}
			{backupVolume !== null ? (
				<PolicyDialog
					key={backupVolume}
					open
					onOpenChange={(open) => (open ? undefined : setBackupVolume(null))}
					serverID={server.id}
					volumes={volumes}
					hostApps={hostApps}
					initialTargetType="volume"
					initialVolume={backupVolume}
				/>
			) : null}
		</div>
	);
}
