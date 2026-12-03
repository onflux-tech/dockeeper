import { useState } from "react";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useConnectContainer } from "@/hooks/use-networks";
import { containerName } from "@/lib/container-view";
import type { NetworkRecord, ServerContainer } from "@/types/pocketbase";
import { ContainerField, DialogError } from "./container-field";

export interface NetworkMembersDialogProps {
	network: NetworkRecord;
	serverName: string;
	containers: ServerContainer[];
	onClose: () => void;
}

export function ConnectDialog({
	network,
	serverName,
	containers,
	onClose,
}: NetworkMembersDialogProps) {
	const [selected, setSelected] = useState("");
	const connect = useConnectContainer();

	const submit = () => {
		const container = containers.find((item) => item.id === selected);
		if (!container) return;
		connect.mutate(
			{ networkId: network.id, containerId: container.id },
			{
				onSuccess: () => {
					toast.success(`Connected ${containerName(container)} to ${network.name}`);
					onClose();
				},
			},
		);
	};

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<ResourceDialogContent className="sm:max-w-[420px]">
				<ResourceDialogHeader
					icon={Link2}
					title="Connect a container"
					description={`to ${network.name} · ${serverName}`}
					onClose={onClose}
				/>
				<ContainerField
					containers={containers}
					value={selected}
					hint={`Lists containers on ${serverName} that aren't on ${network.name} yet.`}
					onChange={setSelected}
				/>
				<DialogError message={connect.error?.message} />
				<div className="flex justify-end gap-2 pt-1">
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button
						className="has-[>svg]:px-3.5"
						disabled={!selected || connect.isPending}
						onClick={submit}
					>
						<Link2 />
						Connect
					</Button>
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
