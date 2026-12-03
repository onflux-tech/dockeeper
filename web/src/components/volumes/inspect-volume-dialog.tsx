import { Copy, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import { DialogError } from "@/components/networks/container-field";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useVolumeInspect, type InspectResponse } from "@/hooks/use-volumes";
import { isAnonymousVolume, volumeDisplayName } from "@/lib/storage-view";
import type { VolumeRecord } from "@/types/pocketbase";

function inspectText(data: InspectResponse): string {
	return JSON.stringify(
		{
			CreatedAt: data.created_at,
			Driver: data.driver,
			Labels: data.labels,
			Mountpoint: data.mountpoint,
			Name: data.name,
			SizeBytes: data.size_bytes || undefined,
		},
		null,
		2,
	);
}

export function InspectVolumeDialog({
	volume,
	serverName,
	onClose,
}: {
	volume: VolumeRecord;
	serverName: string;
	onClose: () => void;
}) {
	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<ResourceDialogContent className="sm:max-w-[640px]">
				<InspectBody volume={volume} serverName={serverName} onClose={onClose} />
			</ResourceDialogContent>
		</Dialog>
	);
}

function InspectBody({
	volume,
	serverName,
	onClose,
}: {
	volume: VolumeRecord;
	serverName: string;
	onClose: () => void;
}) {
	const inspect = useVolumeInspect(volume.id);
	const text = inspect.data ? inspectText(inspect.data) : "";

	const copy = () => {
		navigator.clipboard.writeText(text).then(
			() => toast.success("JSON copied"),
			() => toast.error("Couldn't copy the JSON"),
		);
	};

	return (
		<>
			<ResourceDialogHeader
				icon={ScanSearch}
				title="Inspect volume"
				description={`${volumeDisplayName(volume)} · ${isAnonymousVolume(volume) ? "anonymous" : "named"} · ${serverName}`}
				onClose={onClose}
			/>
			{inspect.isError ? (
				<DialogError message={inspect.error.message} />
			) : (
				<div className="overflow-hidden rounded-lg border border-border bg-background">
					<div className="flex h-[39.5px] items-center gap-2 border-b border-border pr-1.5 pl-3">
						<span className="min-w-0 flex-1 truncate font-mono text-xs text-subtle">
							docker volume inspect
						</span>
						<Button
							variant="ghost"
							className="h-9 gap-2 px-3.5 has-[>svg]:px-3.5"
							disabled={!text}
							onClick={copy}
						>
							<Copy className="size-4" />
							Copy JSON
						</Button>
					</div>
					{text ? (
						<pre className="max-h-80 overflow-auto px-3.5 py-3 font-mono text-xs leading-[19px] text-muted-foreground">
							{text}
						</pre>
					) : (
						<div className="flex flex-col gap-2 px-3.5 py-3" aria-label="Reading the volume">
							<Skeleton className="h-3 w-40" />
							<Skeleton className="h-3 w-64" />
							<Skeleton className="h-3 w-52" />
						</div>
					)}
				</div>
			)}
			<div className="flex justify-end gap-2 pt-1">
				<Button variant="secondary" onClick={onClose}>
					Close
				</Button>
			</div>
		</>
	);
}
