import { useState } from "react";
import { Network } from "lucide-react";
import { toast } from "sonner";
import { failToast, UNDO_DURATION } from "@/lib/toast";
import {
	ResourceDialogContent,
	ResourceDialogHeader,
	DialogCheck,
} from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useCreateNetwork, useRemoveNetworkByName, useServerNetworks } from "@/hooks/use-networks";
import { useServers } from "@/hooks/use-servers";
import { checkAddressing } from "@/lib/subnet";
import { cn } from "@/lib/utils";
import { DialogError } from "./container-field";

interface CreateNetworkDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	serverID: string;
}

const DRIVERS = ["bridge", "overlay", "macvlan", "ipvlan", "none"];
const FIELD = "h-9 bg-background font-mono text-sm";
const LABEL = "flex items-center gap-1 text-[13px] font-medium text-muted-foreground";

export function CreateNetworkDialog({ open, onOpenChange, serverID }: CreateNetworkDialogProps) {
	if (!open) return null;

	return (
		<Dialog open onOpenChange={onOpenChange}>
			<ResourceDialogContent className="gap-5 p-[23px]">
				<CreateNetworkForm serverID={serverID} onClose={() => onOpenChange(false)} />
			</ResourceDialogContent>
		</Dialog>
	);
}

function CreateNetworkForm({ serverID, onClose }: { serverID: string; onClose: () => void }) {
	const { data: servers } = useServers();
	const { data: networks } = useServerNetworks(serverID);
	const create = useCreateNetwork();
	const undo = useRemoveNetworkByName();
	const [name, setName] = useState("");
	const [driver, setDriver] = useState("bridge");
	const [internal, setInternal] = useState(false);
	const [subnet, setSubnet] = useState("");
	const [gateway, setGateway] = useState("");

	const serverName = servers?.find((server) => server.id === serverID)?.name ?? serverID;
	const wanted = name.trim();
	const taken = (networks ?? []).some((network) => network.name === wanted);
	const addressing = checkAddressing(subnet, gateway, networks ?? []);
	const valid = !!wanted && !taken && addressing?.ok !== false;

	const submit = (event: { preventDefault: () => void }) => {
		event.preventDefault();
		if (!valid || create.isPending) return;
		const range = subnet.trim();
		create.mutate(
			{
				server_id: serverID,
				name: wanted,
				driver,
				...(range ? { subnet: range } : {}),
				...(gateway.trim() ? { gateway: gateway.trim() } : {}),
				internal,
			},
			{
				onSuccess: () => {
					toast.success(`Network ${wanted} created`, {
						duration: UNDO_DURATION,
						description: range ? `${driver} · ${range}` : driver,
						action: {
							label: "Undo",
							onClick: () => {
								undo.mutateAsync({ serverID, name: wanted }).then(
									() => toast.success(`Network ${wanted} removed`),
									(error: Error) => failToast(`Couldn't undo: ${error.message}`),
								);
							},
						},
					});
					onClose();
				},
			},
		);
	};

	return (
		<>
			<ResourceDialogHeader
				icon={Network}
				title="New network"
				description={`on ${serverName}`}
				onServer
				onClose={onClose}
			/>
			<form onSubmit={submit} className="flex flex-col gap-5">
				<div className="flex flex-col gap-1.5">
					<label htmlFor="network-name" className={LABEL}>
						Name <span className="text-destructive">*</span>
					</label>
					<Input
						id="network-name"
						className={FIELD}
						autoComplete="off"
						spellCheck={false}
						autoFocus
						data-autofocus
						value={name}
						onChange={(event) => setName(event.target.value)}
					/>
					{taken ? (
						<DialogCheck
							ok={false}
						>{`A network named ${wanted} already exists on this host`}</DialogCheck>
					) : null}
				</div>

				<div className="flex flex-col gap-1.5">
					<span className={LABEL}>Driver</span>
					<div
						role="radiogroup"
						aria-label="Driver"
						className="flex gap-0.5 rounded-lg border border-border bg-background p-0.5"
					>
						{DRIVERS.map((item) => (
							<label
								key={item}
								title={item === "none" ? "Docker only allows the built-in none network" : undefined}
								className={cn(
									"flex h-[30px] flex-1 cursor-pointer items-center justify-center rounded-md px-2 font-mono text-[13px] font-medium has-focus-visible:ring-2 has-focus-visible:ring-ring",
									driver === item ? "bg-secondary text-foreground" : "text-muted-foreground",
									item === "none" && "cursor-not-allowed opacity-45",
								)}
							>
								<input
									type="radio"
									name="network-driver"
									className="sr-only"
									value={item}
									checked={driver === item}
									disabled={item === "none"}
									onChange={() => setDriver(item)}
								/>
								{item}
							</label>
						))}
					</div>
				</div>

				<div className="flex items-start gap-3">
					<div className="flex flex-1 flex-col gap-0.5">
						<label htmlFor="network-internal" className="text-sm font-medium">
							Internal
						</label>
						<span className="text-xs leading-[17px] text-subtle">
							Containers on it can't reach the internet.
						</span>
					</div>
					<Switch id="network-internal" checked={internal} onCheckedChange={setInternal} />
				</div>

				<div className="grid gap-3 sm:grid-cols-2">
					<div className="flex flex-col gap-1.5">
						<label htmlFor="network-subnet" className={LABEL}>
							Subnet <span className="text-xs font-normal text-subtle">optional</span>
						</label>
						<Input
							id="network-subnet"
							className={FIELD}
							placeholder="172.20.0.0/16"
							autoComplete="off"
							value={subnet}
							onChange={(event) => setSubnet(event.target.value)}
						/>
					</div>
					<div className="flex flex-col gap-1.5">
						<label htmlFor="network-gateway" className={LABEL}>
							Gateway <span className="text-xs font-normal text-subtle">optional</span>
						</label>
						<Input
							id="network-gateway"
							className={FIELD}
							placeholder="172.20.0.1"
							autoComplete="off"
							value={gateway}
							onChange={(event) => setGateway(event.target.value)}
						/>
					</div>
				</div>

				{addressing && (networks || !addressing.ok) ? (
					<DialogCheck ok={addressing.ok}>{addressing.message}</DialogCheck>
				) : null}
				<DialogError message={create.error?.message} />

				<div className="flex justify-end gap-2 pt-1">
					<Button type="button" variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button type="submit" disabled={!valid || create.isPending}>
						Create network
					</Button>
				</div>
			</form>
		</>
	);
}
