import { Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ImageListItem } from "@/hooks/use-images";
import { compactBytes } from "@/lib/format";
import { selectionSummary } from "@/lib/image-view";

export function ImageSelectionBar({
	images,
	onRemove,
	onClear,
}: {
	images: ImageListItem[];
	onRemove: () => void;
	onClear: () => void;
}) {
	if (images.length === 0) return null;
	const { servers, size } = selectionSummary(images);

	return (
		<div className="pointer-events-none sticky bottom-4 z-20 flex justify-center">
			<div
				role="toolbar"
				aria-label="Selected images"
				className="pointer-events-auto flex max-w-full items-center gap-2 rounded-xl border border-border-strong bg-popover py-2 pr-2 pl-3.5 shadow-[0_12px_32px_#000000A6]"
			>
				<span className="min-w-0 text-[13px] font-semibold">
					{images.length} selected on {servers} server{servers === 1 ? "" : "s"} ·{" "}
					{compactBytes(size)}
				</span>
				<span className="h-5 w-px shrink-0 bg-border max-sm:hidden" aria-hidden />
				<Button
					variant="destructive"
					className="h-8 shrink-0 gap-2 px-3.5 text-sm has-[>svg]:px-3.5"
					onClick={onRemove}
				>
					<Trash2 className="size-4" />
					Remove
				</Button>
				<span className="h-5 w-px shrink-0 bg-border max-sm:hidden" aria-hidden />
				<Button
					variant="ghost"
					className="size-8 shrink-0 rounded-lg p-0"
					aria-label="Clear selection"
					onClick={onClear}
				>
					<X className="size-[15px]" />
				</Button>
			</div>
		</div>
	);
}
