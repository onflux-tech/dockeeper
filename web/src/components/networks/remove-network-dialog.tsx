import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useRemoveNetwork } from "@/hooks/use-networks";
import type { NetworkRecord } from "@/types/pocketbase";
import { DialogError } from "./container-field";

function connectedText(connected: number | null, unknownReason: string | undefined): string {
	if (connected === null) return unknownReason || "Unknown";
	return connected === 0 ? "None connected" : `${connected} connected`;
}

export function RemoveNetworkDialog({
	network,
	serverName,
	connected,
	unknownReason,
	onClose,
}: {
	network: NetworkRecord;
	serverName: string;
	connected: number | null;
	unknownReason?: string;
	onClose: () => void;
}) {
	const remove = useRemoveNetwork();

	const submit = () => {
		remove.mutate(network.id, {
			onSuccess: () => {
				toast.success(`Network ${network.name} removed`);
				onClose();
			},
		});
	};

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<ResourceDialogContent className="sm:max-w-[420px]">
				<ResourceDialogHeader
					icon={Trash2}
					tone="destructive"
					title={`Remove ${network.name}?`}
					description={`${network.driver} · ${serverName}`}
					onClose={onClose}
				/>
				<dl className="rounded-lg border border-border text-xs">
					{[
						["Containers", connectedText(connected, unknownReason)],
						["Subnet", network.subnet || "—"],
					].map(([label, value]) => (
						<div
							key={label}
							className="flex min-h-8 items-center gap-2.5 border-t border-border px-3 first:border-t-0"
						>
							<dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
							<dd className="min-w-0 flex-1 wrap-anywhere">{value}</dd>
						</div>
					))}
				</dl>
				<p className="text-[13px] leading-5 wrap-anywhere text-muted-foreground">
					Docker deletes the network from {serverName}. This can't be undone.
				</p>
				<DialogError message={remove.error?.message} />
				<div className="flex justify-end gap-2 pt-1">
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button
						variant="destructive"
						className="has-[>svg]:px-3.5"
						disabled={remove.isPending}
						onClick={submit}
					>
						<Trash2 />
						Remove network
					</Button>
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
