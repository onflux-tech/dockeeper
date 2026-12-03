import { Trash2 } from "lucide-react";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { ImageListItem } from "@/hooks/use-images";
import { compactBytes } from "@/lib/format";
import { imageName, selectionSummary } from "@/lib/image-view";

export function RemoveImagesDialog({
	images,
	serverName,
	onClose,
	onConfirm,
}: {
	images: ImageListItem[];
	serverName: (id: string) => string;
	onClose: () => void;
	onConfirm: () => void;
}) {
	const { servers, size } = selectionSummary(images);
	const count = images.length;

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<ResourceDialogContent>
				<ResourceDialogHeader
					icon={Trash2}
					tone="destructive"
					title={`Remove ${count} image${count === 1 ? "" : "s"}?`}
					description={`${servers} server${servers === 1 ? "" : "s"} · frees ${compactBytes(size)}`}
					onClose={onClose}
				/>
				<ul className="max-h-60 overflow-y-auto rounded-lg border border-border">
					{images.map((image) => (
						<li
							key={image.id}
							className="flex items-start gap-2.5 border-t border-border px-3 py-[9px] first:border-t-0"
						>
							<span className="flex min-w-0 flex-1 flex-col gap-0.5">
								<span className="truncate text-[13px] font-medium" title={imageName(image)}>
									{imageName(image)}
								</span>
								<span className="truncate text-xs text-subtle">{serverName(image.server)}</span>
							</span>
							<span className="shrink-0 text-xs text-subtle">{compactBytes(image.size)}</span>
						</li>
					))}
				</ul>
				<p className="text-[13px] leading-5 text-muted-foreground">
					No container uses them. Docker deletes each image with all its tags; pull again to get one
					back.
				</p>
				<div className="flex justify-end gap-2 pt-1">
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button variant="destructive" className="has-[>svg]:px-3.5" onClick={onConfirm}>
						<Trash2 />
						Remove {count}
					</Button>
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
