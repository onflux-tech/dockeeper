import { useState } from "react";
import { HardDrive } from "lucide-react";
import { toast } from "sonner";
import { failToast, UNDO_DURATION } from "@/lib/toast";
import { DialogError } from "@/components/networks/container-field";
import {
	ResourceDialogContent,
	ResourceDialogHeader,
	DialogCheck,
} from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useServers } from "@/hooks/use-servers";
import { useCreateVolume, useRemoveVolumeByName, useServerVolumes } from "@/hooks/use-volumes";
import { ApiRequestError } from "@/lib/api";
import { cn } from "@/lib/utils";

interface CreateVolumeDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	serverID: string;
}

const DRIVERS = ["local", "nfs", "tmpfs"];
const SIZE_PATTERN = /^[1-9][0-9]*[kKmMgG]?$/;
const FIELD = "h-9 bg-background font-mono text-sm";
const LABEL = "flex items-center gap-1 text-[13px] font-medium text-muted-foreground";

export function CreateVolumeDialog({ open, onOpenChange, serverID }: CreateVolumeDialogProps) {
	if (!open) return null;

	return (
		<Dialog open onOpenChange={onOpenChange}>
			<ResourceDialogContent className="gap-5 p-[23px]">
				<CreateVolumeForm serverID={serverID} onClose={() => onOpenChange(false)} />
			</ResourceDialogContent>
		</Dialog>
	);
}

function CreateVolumeForm({ serverID, onClose }: { serverID: string; onClose: () => void }) {
	const { data: servers } = useServers();
	const { data: volumes } = useServerVolumes(serverID);
	const create = useCreateVolume();
	const undo = useRemoveVolumeByName();
	const [name, setName] = useState("");
	const [driver, setDriver] = useState("local");
	const [address, setAddress] = useState("");
	const [path, setPath] = useState("");
	const [size, setSize] = useState("");

	const serverName = servers?.find((server) => server.id === serverID)?.name ?? serverID;
	const wanted = name.trim();
	const conflict =
		create.error instanceof ApiRequestError &&
		create.error.status === 409 &&
		create.variables?.name === wanted;
	const taken = conflict || (volumes ?? []).some((volume) => volume.name === wanted);
	const options: Record<string, Record<string, string> | undefined> = {
		nfs: { addr: address.trim(), path: path.trim() },
		tmpfs: { size: size.trim() },
	};
	const badSize = !!size.trim() && !SIZE_PATTERN.test(size.trim());
	const complete =
		driver === "nfs"
			? !!address.trim() && !!path.trim()
			: driver !== "tmpfs" || SIZE_PATTERN.test(size.trim());
	const valid = !!wanted && !taken && complete;

	const submit = (event: { preventDefault: () => void }) => {
		event.preventDefault();
		if (!valid || create.isPending) return;
		const driverOptions = options[driver];
		create.mutate(
			{
				server_id: serverID,
				name: wanted,
				driver,
				...(driverOptions ? { driver_opts: driverOptions } : {}),
			},
			{
				onSuccess: () => {
					toast.success(`Volume ${wanted} created`, {
						duration: UNDO_DURATION,
						description: `${serverName} · not used by any container yet`,
						action: {
							label: "Undo",
							onClick: () => {
								undo.mutateAsync({ serverID, name: wanted }).then(
									() => toast.success(`Volume ${wanted} removed`),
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
				icon={HardDrive}
				title="New volume"
				description={`on ${serverName}`}
				onServer
				onClose={onClose}
			/>
			<form onSubmit={submit} className="flex flex-col gap-5">
				<div className="flex flex-col gap-1.5">
					<Field
						id="volume-name"
						label="Name"
						value={name}
						invalid={taken}
						autoFocus
						onChange={setName}
					/>
					{wanted && (taken || volumes) ? (
						<DialogCheck ok={!taken}>
							{taken
								? `A volume named ${wanted} already exists on this host`
								: `No volume named ${wanted} on this host`}
						</DialogCheck>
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
								className={cn(
									"flex h-[30px] flex-1 cursor-pointer items-center justify-center rounded-md px-2 font-mono text-[13px] font-medium has-focus-visible:ring-2 has-focus-visible:ring-ring",
									driver === item ? "bg-secondary text-foreground" : "text-muted-foreground",
								)}
							>
								<input
									type="radio"
									name="volume-driver"
									className="sr-only"
									value={item}
									checked={driver === item}
									onChange={() => setDriver(item)}
								/>
								{item}
							</label>
						))}
					</div>
				</div>

				{driver === "nfs" ? (
					<div className="grid gap-3 sm:grid-cols-2">
						<div className="flex flex-col gap-1.5">
							<Field
								id="volume-address"
								label="Server address"
								placeholder="10.0.0.2"
								value={address}
								onChange={setAddress}
							/>
						</div>
						<div className="flex flex-col gap-1.5">
							<Field
								id="volume-path"
								label="Export path"
								placeholder="/srv/share"
								value={path}
								onChange={setPath}
							/>
						</div>
					</div>
				) : null}

				{driver === "tmpfs" ? (
					<div className="flex flex-col gap-1.5">
						<Field
							id="volume-size"
							label="Size"
							placeholder="256m"
							value={size}
							invalid={badSize}
							onChange={setSize}
						/>
						{badSize ? (
							<DialogCheck ok={false}>Use a number with an optional k, m or g</DialogCheck>
						) : null}
					</div>
				) : null}

				<DialogError message={conflict ? undefined : create.error?.message} />

				<div className="flex justify-end gap-2 pt-1">
					<Button type="button" variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button type="submit" disabled={!valid || create.isPending}>
						Create volume
					</Button>
				</div>
			</form>
		</>
	);
}

function Field({
	id,
	label,
	value,
	placeholder,
	invalid = false,
	autoFocus,
	onChange,
}: {
	id: string;
	label: string;
	value: string;
	placeholder?: string;
	invalid?: boolean;
	autoFocus?: boolean;
	onChange: (value: string) => void;
}) {
	return (
		<>
			<label htmlFor={id} className={LABEL}>
				{label} <span className="text-destructive">*</span>
			</label>
			<Input
				id={id}
				className={FIELD}
				autoComplete="off"
				spellCheck={false}
				placeholder={placeholder}
				aria-invalid={invalid}
				autoFocus={autoFocus}
				data-autofocus={autoFocus || undefined}
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
		</>
	);
}
