import { useState } from "react";
import { Unlink2 } from "lucide-react";
import { toast } from "sonner";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useDisconnectContainer } from "@/hooks/use-networks";
import { containerName } from "@/lib/container-view";
import type { NetworkMembersDialogProps } from "./connect-dialog";
import { ContainerField, DialogError } from "./container-field";

export function DisconnectDialog({
	network,
	serverName,
	containers,
	onClose,
}: NetworkMembersDialogProps) {
	const [selected, setSelected] = useState("");
	const disconnect = useDisconnectContainer();
	const container = containers.find((item) => item.id === selected);

	const submit = () => {
		if (!container) return;
		disconnect.mutate(
			{ networkId: network.id, containerId: container.id },
			{
				onSuccess: () => {
					toast.success(`Disconnected ${containerName(container)} from ${network.name}`);
					onClose();
				},
			},
		);
	};

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<ResourceDialogContent className="sm:max-w-[420px]">
				<ResourceDialogHeader
					icon={Unlink2}
					tone="destructive"
					title="Disconnect a container"
					description={`from ${network.name} · ${serverName}`}
					onClose={onClose}
				/>
				<ContainerField
					containers={containers}
					value={selected}
					hint={`Lists only containers connected to ${network.name}.`}
					onChange={setSelected}
				/>
				{container ? (
					<p className="text-[13px] leading-5 wrap-anywhere text-muted-foreground">
						{`${containerName(container)} stops reaching the other containers on ${network.name} right away. Its other networks stay as they are.`}
					</p>
				) : null}
				<DialogError message={disconnect.error?.message} />
				<div className="flex justify-end gap-2 pt-1">
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button
						variant="destructive"
						className="has-[>svg]:px-3.5"
						disabled={!container || disconnect.isPending}
						onClick={submit}
					>
						<Unlink2 />
						Disconnect
					</Button>
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
