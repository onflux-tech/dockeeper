import { Trash2 } from "lucide-react";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { compactBytes } from "@/lib/format";

export interface RemovableImage {
	name: string;
	serverName: string;
	size: number;
}

export function RemoveImageDialog({
	image,
	onClose,
	onConfirm,
}: {
	image: RemovableImage | null;
	onClose: () => void;
	onConfirm: () => void;
}) {
	if (!image) return null;

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<ResourceDialogContent className="sm:max-w-[420px]">
				<ResourceDialogHeader
					icon={Trash2}
					tone="destructive"
					title={`Remove ${image.name}?`}
					description={`${image.serverName} · ${compactBytes(image.size)} · unused`}
					onClose={onClose}
				/>
				<p className="text-[13px] leading-5 wrap-anywhere text-muted-foreground">
					Docker deletes the image and all its tags from {image.serverName}. No container uses it;
					pull it again if you need it back.
				</p>
				<div className="flex justify-end gap-2 pt-1">
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button variant="destructive" className="has-[>svg]:px-3.5" onClick={onConfirm}>
						<Trash2 />
						Remove image
					</Button>
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
