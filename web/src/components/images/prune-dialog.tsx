import { useState } from "react";
import { Eraser, Info } from "lucide-react";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { useImagesList, type ImageListItem } from "@/hooks/use-images";
import { useServers } from "@/hooks/use-servers";
import { formatBytes, plural } from "@/lib/format";
import { imageState, serverBlockedReason } from "@/lib/image-view";
import { cn } from "@/lib/utils";
import { useCleanupStore } from "@/stores/cleanup-store";

interface PruneDialogProps {
	open: boolean;
	serverIDs: string[];
	trail?: string;
	defaultAll?: boolean;
	onOpenChange: (open: boolean) => void;
}

const MODES = [
	{
		all: false,
		label: "Dangling only",
		hint: "Untagged images left behind by rebuilds and pulls.",
	},
	{
		all: true,
		label: "All unused",
		hint: "Every image no container uses, running or stopped.",
	},
];

export function PruneDialog({ open, onOpenChange, ...props }: PruneDialogProps) {
	if (!open) return null;

	return (
		<Dialog open onOpenChange={onOpenChange}>
			<ResourceDialogContent>
				<PruneBody {...props} onClose={() => onOpenChange(false)} />
			</ResourceDialogContent>
		</Dialog>
	);
}

function prunable(images: ImageListItem[], serverID: string, all: boolean): ImageListItem[] {
	return images.filter((image) => {
		const state = imageState(image);
		return image.server === serverID && (all ? state !== "used" : state === "dangling");
	});
}

function totalSize(images: ImageListItem[]): number {
	return images.reduce((sum, image) => sum + image.size, 0);
}

function PruneBody({
	serverIDs,
	trail,
	defaultAll = false,
	onClose,
}: {
	serverIDs: string[];
	trail?: string;
	defaultAll?: boolean;
	onClose: () => void;
}) {
	const { data: servers } = useServers();
	const { data: images } = useImagesList();
	const startPrune = useCleanupStore((state) => state.startPrune);
	const [all, setAll] = useState(defaultAll);
	const [unchecked, setUnchecked] = useState<string[]>([]);

	const byID = new Map((servers ?? []).map((server) => [server.id, server]));
	const nameOf = (id: string) => byID.get(id)?.name ?? id;
	const fleet = serverIDs.length > 1;
	const reasonOf = (id: string) =>
		serverBlockedReason(byID.get(id)) ||
		(fleet && images && prunable(images, id, all).length === 0 ? "nothing to prune" : "");
	const eligible = serverIDs.filter((id) => !reasonOf(id));
	const selected = eligible.filter((id) => !unchecked.includes(id));
	const chosen = images ? selected.flatMap((id) => prunable(images, id, all)) : null;
	const frees =
		chosen && selected.length > 0 ? `Frees about ${formatBytes(totalSize(chosen))}.` : "";
	const blockedAlone = !fleet && servers ? reasonOf(serverIDs[0] ?? "") : "";
	const note = [
		fleet
			? "Runs on each server in turn. If one fails, the others still run, and you get the result per server."
			: "",
		frees,
	]
		.filter(Boolean)
		.join(" ");
	const title = fleet
		? `Prune images on ${plural(selected.length, "server")}?`
		: `Prune images on ${nameOf(serverIDs[0] ?? "")}?`;

	const confirm = () => {
		startPrune(
			selected.map((id) => ({ id, name: nameOf(id) })),
			all,
		);
		onClose();
	};

	return (
		<>
			<ResourceDialogHeader
				icon={Eraser}
				tone="destructive"
				title={title}
				description={trail ?? "Servers › Images"}
				onClose={onClose}
			/>

			<div role="radiogroup" aria-label="What to prune" className="flex flex-col gap-2">
				{MODES.map((mode) => (
					<label
						key={mode.label}
						className={cn(
							"flex cursor-pointer gap-2.5 rounded-lg border px-3 py-2.5",
							mode.all === all ? "border-primary bg-primary/4" : "border-border bg-background",
						)}
					>
						<input
							type="radio"
							name="prune-mode"
							className="peer sr-only"
							checked={mode.all === all}
							onChange={() => setAll(mode.all)}
						/>
						<span
							aria-hidden
							className={cn(
								"flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px] peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
								mode.all === all ? "border-primary" : "border-control",
							)}
						>
							{mode.all === all ? <span className="size-2 rounded-full bg-primary" /> : null}
						</span>
						<span className="flex flex-1 flex-col gap-0.5">
							<span className="text-[13px] font-medium">{mode.label}</span>
							<span className="text-xs text-subtle">{mode.hint}</span>
						</span>
					</label>
				))}
			</div>

			{blockedAlone ? (
				<p role="alert" className="text-[13px] leading-5 wrap-anywhere text-destructive">
					{nameOf(serverIDs[0] ?? "")}: {blockedAlone}
				</p>
			) : null}

			{fleet ? (
				<ul className="max-h-60 overflow-y-auto rounded-lg border border-border">
					{serverIDs.map((id) => {
						const blocked = reasonOf(id);
						const own = images ? prunable(images, id, all) : null;
						return (
							<li key={id} className="border-t border-border first:border-t-0">
								<label
									className={cn("flex h-[38px] items-center gap-2.5 px-3", blocked && "opacity-50")}
								>
									<Checkbox
										aria-label={nameOf(id)}
										checked={selected.includes(id)}
										disabled={!!blocked}
										onCheckedChange={() =>
											setUnchecked((current) =>
												current.includes(id)
													? current.filter((item) => item !== id)
													: [...current, id],
											)
										}
									/>
									<span className="min-w-0 flex-1 truncate text-[13px]">{nameOf(id)}</span>
									{blocked ? (
										<span className="text-xs text-subtle">{blocked}</span>
									) : (
										<span className="font-mono text-xs text-muted-foreground">
											{own
												? `${plural(own.length, "image")} · ${formatBytes(totalSize(own))}`
												: "—"}
										</span>
									)}
								</label>
							</li>
						);
					})}
				</ul>
			) : null}

			{note ? (
				<p className="flex gap-2 text-xs leading-[17px] text-subtle">
					<Info className="mt-0.5 size-[13px] shrink-0" aria-hidden />
					<span>{note}</span>
				</p>
			) : null}

			<div className="flex justify-end gap-2 pt-1">
				<Button variant="ghost" onClick={onClose}>
					Cancel
				</Button>
				<Button
					variant="destructive"
					className="has-[>svg]:px-3.5"
					disabled={selected.length === 0 || chosen?.length === 0}
					onClick={confirm}
				>
					<Eraser />
					{chosen ? `Prune ${plural(chosen.length, "image")}` : "Prune images"}
				</Button>
			</div>
		</>
	);
}
