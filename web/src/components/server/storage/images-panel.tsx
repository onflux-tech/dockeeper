import { useState, type ReactNode } from "react";
import { ChevronDown, CircleX, Download, Sparkles, Trash2, Unplug } from "lucide-react";
import { PruneDialog } from "@/components/images/prune-dialog";
import { RemoveImageDialog } from "@/components/images/remove-image-dialog";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useImageRemove, type ImageListItem } from "@/hooks/use-images";
import { compactBytes, formatBytes } from "@/lib/format";
import { imageName, imageState, imageTotals } from "@/lib/image-view";
import { cn } from "@/lib/utils";
import { useCleanupStore } from "@/stores/cleanup-store";
import { usePullStore } from "@/stores/pull-store";
import type { ServerRecord } from "@/types/pocketbase";
import { PanelError } from "./panel-error";

const PREVIEW = 9;
const ITEM = "h-8 gap-2.5 rounded-md px-2.5 text-[13px] [&_svg]:size-[15px]!";

export function ImagesPanel({
	server,
	images,
	canManage,
	isOffline,
	error,
	onRetry,
}: {
	server: ServerRecord;
	images: ImageListItem[];
	canManage: boolean;
	isOffline: boolean;
	error?: string | null;
	onRetry?: () => void;
}) {
	const [prune, setPrune] = useState<{ all: boolean } | null>(null);
	const [removing, setRemoving] = useState<ImageListItem | null>(null);
	const [showAll, setShowAll] = useState(false);
	const remove = useImageRemove();
	const openPull = usePullStore((state) => state.open);
	const openReview = useCleanupStore((state) => state.openReview);
	const retry = useCleanupStore((state) => state.retry);
	const run = useCleanupStore((state) => state.runs[server.id]);

	const totals = imageTotals(images);
	const dangling = totals.dangling;
	const failure = run?.finished
		? run.steps.find((step) => step.kind === "images" && step.state === "failed")
		: undefined;
	const sorted = [...images].sort(
		(a, b) => b.size - a.size || imageName(a).localeCompare(imageName(b)),
	);
	const visible = showAll ? sorted : sorted.slice(0, PREVIEW);
	const share = totals.total.size > 0 ? (totals.used.size / totals.total.size) * 100 : 0;
	const writable = canManage && !isOffline;

	if (error) {
		return (
			<section
				aria-label="Images"
				className="flex w-full shrink-0 flex-col overflow-hidden rounded-[10px] border border-border bg-card leading-[normal] xl:w-[340px]"
			>
				<h2 className="px-4 py-3.5 text-sm font-semibold">Images</h2>
				<PanelError title="Couldn't load images" message={error} onRetry={onRetry} />
			</section>
		);
	}

	return (
		<section
			aria-label="Images"
			className="flex w-full shrink-0 flex-col overflow-hidden rounded-[10px] border border-border bg-card leading-[normal] xl:w-[340px]"
		>
			<div className="flex items-center gap-2 px-4 py-3.5">
				<h2 className="text-sm font-semibold">Images</h2>
				<span className="rounded-lg bg-secondary px-1.5 py-px font-mono text-[11px] font-semibold text-muted-foreground">
					{totals.total.count}
				</span>
				<span className="flex-1" />
				{canManage ? (
					<OfflineHint offline={isOffline} serverName={server.name}>
						<Button
							variant="outline"
							className="h-7 gap-[5px] rounded-[7px] px-2.5 text-xs disabled:opacity-45 has-[>svg]:px-2.5"
							disabled={isOffline}
							onClick={() => openPull({ ref: "", serverIDs: [server.id] })}
						>
							<Download className="size-[13px]" />
							Pull
						</Button>
					</OfflineHint>
				) : null}
			</div>

			<div className="flex flex-col gap-2.5 px-4 pb-3.5">
				<p className="flex items-end gap-1.5">
					<span className="font-mono text-lg leading-[normal] font-semibold">
						{formatBytes(totals.total.size)}
					</span>
					<span className="text-xs leading-[normal] text-subtle">
						on disk across {totals.total.count} image{totals.total.count === 1 ? "" : "s"}
					</span>
				</p>
				<span className="flex h-2 gap-0.5 overflow-hidden rounded-[4px] bg-secondary" aria-hidden>
					<span className="bg-primary" style={{ width: `${share}%` }} />
					{totals.unused.size > 0 ? <span className="flex-1 bg-subtle" /> : null}
				</span>
				<div className="flex flex-wrap gap-4 text-xs">
					<Legend swatch="bg-primary" label="In use" bucket={totals.used} />
					<Legend swatch="bg-subtle" label="Unused" bucket={totals.unused} />
				</div>
			</div>

			{canManage ? (
				<div className="flex gap-1.5 px-4 pb-3.5">
					<OfflineHint offline={isOffline} serverName={server.name} className="flex-1">
						<Button
							variant="secondary"
							className="h-8 flex-1 gap-1.5 text-xs disabled:opacity-45"
							disabled={!writable || dangling.count === 0}
							onClick={() => setPrune({ all: false })}
						>
							<Trash2 className="size-[13px]" />
							Prune {dangling.count} dangling
							<span className="font-mono font-normal text-subtle">
								{compactBytes(dangling.size)}
							</span>
						</Button>
					</OfflineHint>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								variant="outline"
								className="group size-8 shrink-0 p-0 data-[state=open]:border-primary data-[state=open]:bg-secondary"
								aria-label="More prune options"
								disabled={!writable}
							>
								<ChevronDown className="size-3.5 group-data-[state=open]:rotate-180" />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent
							align="end"
							className="w-[360px] max-w-[calc(100vw-32px)] rounded-[10px] border-border-strong bg-popover p-1.5 shadow-menu"
						>
							<DropdownMenuLabel className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-normal wrap-anywhere text-subtle">
								Prune on {server.name}
							</DropdownMenuLabel>
							<DropdownMenuItem
								className={ITEM}
								disabled={dangling.count === 0}
								onSelect={() => setPrune({ all: false })}
							>
								<Trash2 />
								Dangling only
								<span className="ml-auto font-mono text-xs text-subtle">
									{dangling.count} · {compactBytes(dangling.size)}
								</span>
							</DropdownMenuItem>
							<DropdownMenuItem
								className={ITEM}
								disabled={totals.unused.count === 0}
								onSelect={() => setPrune({ all: true })}
							>
								<Trash2 />
								All unused images
								<span className="ml-auto font-mono text-xs text-subtle">
									{totals.unused.count} · {compactBytes(totals.unused.size)}
								</span>
							</DropdownMenuItem>
							<DropdownMenuSeparator className="bg-border-strong" />
							<DropdownMenuItem
								className={cn(ITEM, "[&_svg]:text-primary!")}
								onSelect={() => openReview(server.id)}
							>
								<Sparkles />
								Review cleanup…
							</DropdownMenuItem>
							<p className="px-2.5 pt-1 pb-1.5 text-[11px] leading-4 text-subtle">
								Prune asks first. Review cleanup also lists unused volumes.
							</p>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			) : null}

			{failure ? (
				<div
					role="alert"
					className="flex flex-col gap-1.5 border-l-2 border-destructive bg-destructive/6 px-3.5 py-2.5"
				>
					<div className="flex items-center gap-1.5">
						<CircleX className="size-[13px] shrink-0 text-destructive" aria-hidden />
						<span className="flex-1 text-[13px] font-semibold">Prune failed</span>
						{writable ? (
							<button
								type="button"
								className="rounded-sm text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => retry(server.id, "images")}
							>
								Try again
							</button>
						) : null}
					</div>
					<p className="font-mono text-[11px] wrap-anywhere text-muted-foreground">
						{failure.error}
					</p>
				</div>
			) : null}

			<div className="flex h-[31.5px] items-center gap-2 border-t border-border bg-background px-4 text-xs font-medium text-subtle">
				<span className="flex-1">Largest images</span>
				<span>Size</span>
				<span className="w-6" />
			</div>
			{visible.length === 0 ? (
				<p className="border-t border-border px-4 py-6 text-center text-xs text-subtle">
					No images on this server
				</p>
			) : (
				<ul className={cn(isOffline && "opacity-55")}>
					{visible.map((image) => {
						const state = imageState(image);
						const name = imageName(image);
						return (
							<li
								key={image.id}
								className="group flex h-[39.5px] items-center gap-2 border-t border-border px-4 hover:bg-secondary"
							>
								<span
									className={cn(
										"min-w-0 truncate font-mono text-xs font-medium",
										state !== "used" && "text-muted-foreground",
									)}
									title={name}
								>
									{name}
								</span>
								{state !== "used" ? (
									<span className="shrink-0 rounded-[5px] border border-border px-1.5 py-px text-[11px] text-subtle">
										{state}
									</span>
								) : null}
								<span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
									{compactBytes(image.size)}
								</span>
								<span className="w-6 shrink-0">
									{state !== "used" && writable ? (
										<Button
											variant="outline"
											className="size-6 rounded-md bg-card p-0 text-destructive opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100 has-[>svg]:px-0 [@media(hover:none)]:opacity-100"
											aria-label={`Remove ${name}`}
											onClick={() => setRemoving(image)}
										>
											<Trash2 className="size-[13px]" />
										</Button>
									) : null}
								</span>
							</li>
						);
					})}
				</ul>
			)}
			{!showAll && sorted.length > PREVIEW ? (
				<button
					type="button"
					className="flex h-[35.5px] items-center gap-1 border-t border-border px-4 text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={() => setShowAll(true)}
				>
					Show all {sorted.length}
					<ChevronDown className="size-[13px]" aria-hidden />
				</button>
			) : null}

			<PruneDialog
				open={prune !== null}
				serverIDs={[server.id]}
				trail={`${server.name} › Storage`}
				defaultAll={prune?.all}
				onOpenChange={(open) => (open ? undefined : setPrune(null))}
			/>
			<RemoveImageDialog
				image={
					removing
						? { name: imageName(removing), serverName: server.name, size: removing.size }
						: null
				}
				onClose={() => setRemoving(null)}
				onConfirm={() => {
					if (!removing) return;
					remove.mutate({ id: removing.id, force: true });
					setRemoving(null);
				}}
			/>
		</section>
	);
}

function OfflineHint({
	offline,
	serverName,
	className,
	children,
}: {
	offline: boolean;
	serverName: string;
	className?: string;
	children: ReactNode;
}) {
	if (!offline) return children;
	return (
		<TooltipProvider>
			<Tooltip>
				<TooltipTrigger asChild>
					<span className={cn("inline-flex", className)} tabIndex={0}>
						{children}
					</span>
				</TooltipTrigger>
				<TooltipContent className="flex items-center gap-1.5 border border-border bg-secondary text-[11px] text-foreground">
					<Unplug className="size-3" aria-hidden />
					{serverName} is offline
				</TooltipContent>
			</Tooltip>
		</TooltipProvider>
	);
}

function Legend({
	swatch,
	label,
	bucket,
}: {
	swatch: string;
	label: string;
	bucket: { count: number; size: number };
}) {
	return (
		<span className="flex items-center gap-1.5">
			<span className={cn("size-2 rounded-[2px]", swatch)} aria-hidden />
			<span className="text-muted-foreground">{label}</span>
			<span className="font-mono">
				{bucket.count} · {formatBytes(bucket.size)}
			</span>
		</span>
	);
}
