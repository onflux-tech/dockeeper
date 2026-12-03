import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { ImageListItem } from "@/hooks/use-images";
import { ageInWords, compactBytes } from "@/lib/format";
import {
	IMAGE_SORT_LABELS,
	imageName,
	imageState,
	shortImageID,
	splitReference,
	type ImageSortKey,
} from "@/lib/image-view";
import { cn } from "@/lib/utils";

const COLUMNS: { key: ImageSortKey; className: string }[] = [
	{ key: "name", className: "" },
	{ key: "server", className: "hidden w-[144px] @min-[560px]:table-cell" },
	{ key: "id", className: "hidden w-[132px] @min-[960px]:table-cell" },
	{ key: "size", className: "w-[92px]" },
	{ key: "in_use", className: "hidden w-[132px] @min-[640px]:table-cell @min-[960px]:w-[162px]" },
	{ key: "created", className: "hidden w-[122px] @min-[960px]:table-cell" },
];

interface ImagesTableProps {
	rows: ImageListItem[];
	serverName: (id: string) => string;
	offline: Set<string>;
	selected: Set<string>;
	canManage: boolean;
	sort: ImageSortKey;
	dir: "asc" | "desc";
	onSort: (key: ImageSortKey) => void;
	onToggle: (id: string) => void;
	onToggleAll: (ids: string[], checked: boolean) => void;
	onRemove: (image: ImageListItem) => void;
}

export function ImagesTable({
	rows,
	serverName,
	offline,
	selected,
	canManage,
	sort,
	dir,
	onSort,
	onToggle,
	onToggleAll,
	onRemove,
}: ImagesTableProps) {
	const selectable = rows.filter((image) => !image.in_use && !offline.has(image.server));
	const picked = selectable.filter((image) => selected.has(image.id)).length;
	const allState =
		picked === 0 ? false : picked === selectable.length ? true : ("indeterminate" as const);
	const Arrow = dir === "asc" ? ArrowUp : ArrowDown;

	return (
		<div className="@container">
			<table className="w-full table-fixed border-collapse text-left">
				<thead>
					<tr className="h-[34px] bg-background text-xs font-medium text-subtle">
						{canManage ? (
							<th className="w-[44px] pl-4 font-medium">
								<Checkbox
									aria-label="Select all images on this page"
									checked={allState}
									disabled={selectable.length === 0}
									onCheckedChange={() =>
										onToggleAll(
											selectable.map((image) => image.id),
											allState !== true,
										)
									}
								/>
							</th>
						) : null}
						{COLUMNS.map((column) => (
							<th
								key={column.key}
								aria-sort={
									sort === column.key ? (dir === "asc" ? "ascending" : "descending") : undefined
								}
								className={cn("px-1.5 font-medium", !canManage && "first:pl-4", column.className)}
							>
								<button
									type="button"
									className={cn(
										"flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
										sort === column.key && "text-foreground",
									)}
									onClick={() => onSort(column.key)}
								>
									{IMAGE_SORT_LABELS[column.key]}
									{sort === column.key ? <Arrow className="size-3" aria-hidden /> : null}
								</button>
							</th>
						))}
						{canManage ? (
							<th className="w-[56px] pr-4">
								<span className="sr-only">Actions</span>
							</th>
						) : null}
					</tr>
				</thead>
				<tbody>
					{rows.map((image) => {
						const name = imageName(image);
						const { repository, tag } = splitReference(name);
						const blocked = image.in_use || offline.has(image.server);
						const checked = selected.has(image.id) && !blocked;
						return (
							<tr
								key={image.id}
								className={cn(
									"h-[43.5px] border-t border-border",
									checked && "bg-primary/5",
									offline.has(image.server) && "opacity-50",
								)}
							>
								{canManage ? (
									<td className="pl-4">
										<Checkbox
											aria-label={`Select ${name}`}
											checked={checked}
											disabled={blocked}
											onCheckedChange={() => onToggle(image.id)}
										/>
									</td>
								) : null}
								<td className={cn("px-1.5", !canManage && "pl-4")}>
									<span className="flex min-w-0 flex-col">
										<span className="truncate font-mono text-[13px]" title={name}>
											{imageState(image) === "dangling" ? (
												<>
													<span className="font-medium text-subtle">{"<none>"}</span>
													<span className="text-subtle">{":<none>"}</span>
													<span
														data-testid="dangling-id"
														className="text-subtle @min-[960px]:hidden"
													>
														{` ${shortImageID(image.image_id).slice(0, 8)}`}
													</span>
												</>
											) : (
												<>
													<span className="font-medium">{repository}</span>
													{tag ? <span className="text-subtle">:{tag}</span> : null}
												</>
											)}
										</span>
										<span className="truncate text-[11px] text-subtle @min-[560px]:hidden">
											{serverName(image.server)}
										</span>
									</span>
								</td>
								<td className="hidden truncate px-1.5 text-xs text-muted-foreground @min-[560px]:table-cell">
									{serverName(image.server)}
								</td>
								<td className="hidden truncate px-1.5 font-mono text-xs text-subtle @min-[960px]:table-cell">
									{shortImageID(image.image_id)}
								</td>
								<td className="px-1.5 font-mono text-xs text-muted-foreground">
									{compactBytes(image.size)}
								</td>
								<td className="hidden px-1.5 @min-[640px]:table-cell">
									<ImageUse image={image} />
								</td>
								<td className="hidden truncate px-1.5 text-xs text-subtle @min-[960px]:table-cell">
									{ageInWords(image.image_created_at)}
								</td>
								{canManage ? (
									<td className="pr-4 text-right">
										<Button
											variant="ghost"
											className="size-7 rounded-md p-0 disabled:opacity-35"
											aria-label={`Remove ${name}`}
											disabled={blocked}
											onClick={() => onRemove(image)}
										>
											<Trash2 className="size-[15px]" />
										</Button>
									</td>
								) : null}
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}

function ImageUse({ image }: { image: ImageListItem }) {
	if (image.in_use && image.containers > 0) {
		return (
			<span className="text-xs text-muted-foreground">
				{image.containers} container{image.containers === 1 ? "" : "s"}
			</span>
		);
	}
	const state = imageState(image);
	const label = state === "used" ? "In use" : state === "dangling" ? "Dangling" : "Unused";
	return (
		<span className="inline-flex rounded-md bg-secondary px-[7px] py-0.5 text-[11px] font-medium text-muted-foreground">
			{label}
		</span>
	);
}
