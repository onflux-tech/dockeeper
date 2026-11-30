import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
	Archive,
	ArrowUpRight,
	Check,
	ChevronDown,
	CircleCheck,
	Container,
	Copy,
	KeyRound,
	LoaderCircle,
	Server,
	ShieldCheck,
	Tag,
	Terminal,
	X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useHasCapability } from "@/hooks/use-permissions";
import {
	useInstallScript,
	useProvisionServer,
	useQuickInstallCommand,
	useServers,
	useUpdateServer,
} from "@/hooks/use-servers";
import { connectionFacts, formatElapsed, maskCommand } from "@/lib/fleet";

type SheetMode = "named" | "quick";
type InstallMode = "binary" | "docker";

export interface AddServerSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	initialMode?: SheetMode;
}

export function AddServerSheet({ open, onOpenChange, initialMode = "named" }: AddServerSheetProps) {
	const navigate = useNavigate();
	const canViewSettings = useHasCapability("settings.view");

	const [mode, setMode] = useState<SheetMode>(initialMode);
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [serverID, setServerID] = useState("");
	const [provisionedName, setProvisionedName] = useState("");
	const [installMode, setInstallMode] = useState<InstallMode>("binary");
	const [editing, setEditing] = useState(false);
	const [editName, setEditName] = useState("");
	const [editDescription, setEditDescription] = useState("");
	const [editError, setEditError] = useState("");
	const [copied, setCopied] = useState(false);
	const [elapsed, setElapsed] = useState(0);

	const provision = useProvisionServer();
	const updateServer = useUpdateServer();
	const installScript = useInstallScript(serverID, installMode);
	const quickInstall = useQuickInstallCommand(mode === "quick");
	const serversQuery = useServers(!!serverID, 3000);

	const provisioned = serversQuery.data?.find((server) => server.id === serverID);
	const connected = provisioned?.status === "online";

	useEffect(() => {
		if (!serverID || connected) return;
		const startedAt = Date.now();
		setElapsed(0);
		const timer = setInterval(() => {
			setElapsed(Math.floor((Date.now() - startedAt) / 1000));
		}, 1000);
		return () => clearInterval(timer);
	}, [serverID, connected]);

	useEffect(() => {
		setMode(initialMode);
	}, [initialMode]);

	function copyCommand(command: string | undefined) {
		if (!command) return;
		void navigator.clipboard.writeText(command).then(() => {
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		});
	}

	function handleProvision() {
		const trimmed = name.trim();
		if (!trimmed) return;
		provision.mutate(
			{ name: trimmed, description: description.trim() },
			{
				onSuccess: (data) => {
					setServerID(data.id);
					setProvisionedName(data.name || trimmed);
				},
			},
		);
	}

	function startEditing() {
		setEditName(provisionedName);
		setEditDescription(description);
		setEditError("");
		setEditing(true);
	}

	function saveEdit() {
		const trimmed = editName.trim();
		if (!trimmed) return;
		updateServer.mutate(
			{
				id: serverID,
				name: trimmed,
				description: editDescription.trim(),
				view_scope: provisioned?.view_scope ?? "auto",
			},
			{
				onSuccess: (data) => {
					setProvisionedName(data.name);
					setDescription(data.description);
					setEditing(false);
				},
				onError: (error) => setEditError(error.message),
			},
		);
	}

	const displayName = provisionedName || name.trim() || "this server";
	const namedCommand = installScript.data?.command;
	const quickCommand = quickInstall.data?.command;

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent
				showCloseButton={false}
				className="w-full gap-0 border-l border-border bg-card p-0 shadow-[-16px_0_48px_#00000099] sm:max-w-[640px]"
			>
				<SheetTitle className="sr-only">Add server</SheetTitle>
				<SheetDescription className="sr-only">
					Install the Dockeeper agent on a new server.
				</SheetDescription>

				<div className="flex min-h-[63.5px] shrink-0 flex-wrap items-center gap-3 border-b border-border px-6 py-2">
					<div className="flex items-center gap-3">
						<span className="flex size-8 items-center justify-center rounded-lg border border-border bg-secondary">
							<Server className="size-4" />
						</span>
						<span className="text-[18px] font-semibold">Add server</span>
					</div>
					<div className="ml-auto flex items-center gap-2">
						<div className="flex gap-0.5 rounded-lg border border-border bg-background p-0.5">
							<button
								type="button"
								aria-pressed={mode === "named"}
								onClick={() => setMode("named")}
								className={`h-7 rounded-md px-2.5 text-[12px] font-medium ${
									mode === "named" ? "bg-secondary text-foreground" : "text-muted-foreground"
								}`}
							>
								Name it first
							</button>
							<button
								type="button"
								aria-pressed={mode === "quick"}
								onClick={() => setMode("quick")}
								className={`h-7 rounded-md px-2.5 text-[12px] font-medium ${
									mode === "quick" ? "bg-secondary text-foreground" : "text-muted-foreground"
								}`}
							>
								Quick install
							</button>
						</div>
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label="Close"
							onClick={() => onOpenChange(false)}
						>
							<X className="size-[18px]" />
						</Button>
					</div>
				</div>

				{mode === "quick" ? (
					<>
						<div className="flex flex-1 flex-col gap-[18px] overflow-y-auto overflow-x-hidden p-6">
							<p className="text-[13px] leading-5 text-muted-foreground">
								One command for any number of servers. Each one enrolls with the global enrollment
								token and shows up under its hostname. Rename it afterwards.
							</p>

							<CommandBlock
								command={quickCommand}
								loading={quickInstall.isLoading}
								error={quickInstall.isError ? "Couldn't load the install command." : ""}
								onRetry={() => void quickInstall.refetch()}
								copied={copied}
								onCopy={() => copyCommand(quickCommand)}
							/>

							<Needs />

							<div className="flex items-start gap-2.5 rounded-[10px] border border-border bg-background px-3.5 py-3">
								<KeyRound className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
								<div className="flex flex-1 flex-col gap-1">
									<span className="text-[13px] font-semibold">
										Anyone with this command can enroll a server
									</span>
									<p className="text-[12px] leading-[17px] text-muted-foreground">
										Share it like a password. Rotate the token in Settings › System to stop old
										commands from enrolling new servers.
									</p>
									{canViewSettings && (
										<Link
											to="/settings?tab=system"
											className="flex w-fit items-center gap-1.5 text-[12px] font-medium text-primary"
										>
											Open Settings › System
											<ArrowUpRight className="size-3" />
										</Link>
									)}
								</div>
							</div>

							<p className="text-[12px] leading-[17px] text-subtle">
								Deleted a server before? The global token is rejected for its hostname until you add
								it with Name it first.
							</p>

							<div className="flex flex-col gap-2">
								<span className="text-[12px] font-medium text-subtle">When to use which</span>
								<div className="flex gap-2.5 text-[12px]">
									<span className="w-[110px] shrink-0 font-medium">Name it first</span>
									<span className="text-muted-foreground">
										one server, named before it connects, with its own token
									</span>
								</div>
								<div className="flex gap-2.5 text-[12px]">
									<span className="w-[110px] shrink-0 font-medium">Quick install</span>
									<span className="text-muted-foreground">
										many servers at once, named by hostname, one shared token
									</span>
								</div>
							</div>
						</div>

						<div className="flex h-[63.5px] shrink-0 items-center justify-end gap-2.5 border-t border-border px-6">
							<Button variant="ghost" className="h-9 px-3.5" onClick={() => onOpenChange(false)}>
								Close
							</Button>
						</div>
					</>
				) : (
					<>
						<div className="flex flex-1 flex-col overflow-y-auto overflow-x-hidden px-6 py-2">
							{!serverID ? (
								<div className="flex flex-col gap-4 py-4">
									<div className="flex flex-col gap-2">
										<Label htmlFor="server-name">Server name</Label>
										<Input
											id="server-name"
											value={name}
											onChange={(event) => setName(event.target.value)}
											placeholder="e.g. edge-01"
											autoFocus
										/>
									</div>
									<div className="flex flex-col gap-2">
										<Label htmlFor="server-description">
											Description{" "}
											<span className="font-normal text-muted-foreground">(optional)</span>
										</Label>
										<Input
											id="server-description"
											value={description}
											onChange={(event) => setDescription(event.target.value)}
											placeholder="e.g. Edge proxy in São Paulo"
										/>
									</div>
									{provision.isError && (
										<p className="text-[12px] text-destructive">{provision.error?.message}</p>
									)}
								</div>
							) : (
								<>
									<StepShell done={!editing}>
										<div className="flex w-full items-center gap-2">
											<span className="text-[14px] font-semibold">Name</span>
											<span className="flex-1" />
											{!editing && (
												<button
													type="button"
													className="text-[12px] font-medium text-primary"
													onClick={startEditing}
												>
													Edit
												</button>
											)}
										</div>
										{editing ? (
											<div className="flex w-full flex-col gap-3">
												<Input
													value={editName}
													onChange={(event) => setEditName(event.target.value)}
													aria-label="Server name"
												/>
												<Input
													value={editDescription}
													onChange={(event) => setEditDescription(event.target.value)}
													aria-label="Description"
												/>
												{editError && <p className="text-[12px] text-destructive">{editError}</p>}
												<div className="flex gap-2">
													<Button
														variant="ghost"
														size="sm"
														onClick={() => setEditing(false)}
														className="h-8 px-3 text-[12px]"
													>
														Cancel
													</Button>
													<Button
														size="sm"
														onClick={saveEdit}
														disabled={!editName.trim() || updateServer.isPending}
														className="h-8 px-3 text-[12px]"
													>
														Save
													</Button>
												</div>
											</div>
										) : (
											<div className="flex items-center gap-2">
												<span className="font-mono text-[13px] font-medium">{provisionedName}</span>
												{description && (
													<span className="text-[13px] text-muted-foreground">· {description}</span>
												)}
											</div>
										)}
									</StepShell>

									<StepShell done>
										<span className="text-[14px] font-semibold">How the agent runs</span>
										<div className="flex w-full flex-col gap-2.5 sm:flex-row">
											<InstallOption
												selected={installMode === "binary"}
												title="Install script"
												description="Binary and a systemd service. Sees containers and host apps (systemd, PM2)."
												icon={Terminal}
												onSelect={() => setInstallMode("binary")}
											/>
											<InstallOption
												selected={installMode === "docker"}
												title="Docker container"
												description="Runs beside your containers with the Docker socket read-only. Host apps aren't visible from inside it."
												icon={Container}
												onSelect={() => setInstallMode("docker")}
											/>
										</div>
									</StepShell>

									<StepShell done>
										<span className="text-[14px] font-semibold">Run this on {displayName}</span>
										<CommandBlock
											command={namedCommand}
											loading={installScript.isLoading}
											error={installScript.isError ? "Couldn't load the install command." : ""}
											onRetry={() => void installScript.refetch()}
											copied={copied}
											onCopy={() => copyCommand(namedCommand)}
										/>
										<Needs />
									</StepShell>

									<StepShell done={connected} pending={!connected}>
										<div className="flex w-full items-center gap-2">
											<span className="text-[14px] font-semibold">
												{connected ? `${displayName} connected` : `${displayName} is pending`}
											</span>
											<span className="flex-1" />
											<span className="font-mono text-[12px] text-subtle">
												{connected ? `after ${formatElapsed(elapsed)}` : formatElapsed(elapsed)}
											</span>
										</div>

										{connected ? (
											<div className="flex w-full items-center gap-3 rounded-[10px] border border-primary/25 bg-primary/[0.06] px-3.5 py-3">
												<CircleCheck className="size-4 shrink-0 text-primary" />
												<div className="flex flex-col gap-0.5">
													<span className="text-[13px] font-semibold">{displayName} is online</span>
													<span className="text-[12px] leading-[17px] text-muted-foreground">
														{provisioned ? connectionFacts(provisioned) : "—"}
													</span>
												</div>
											</div>
										) : (
											<div className="flex w-full items-center gap-3 rounded-[10px] border border-border bg-background px-3.5 py-3">
												<LoaderCircle className="size-4 shrink-0 animate-spin" />
												<div className="flex flex-1 flex-col gap-0.5">
													<span className="text-[13px] font-semibold">
														{displayName} is pending
													</span>
													<span className="text-[12px] leading-[17px] text-muted-foreground">
														This updates by itself. You can close the sheet; {displayName} stays
														pending in the list until the agent connects.
													</span>
												</div>
											</div>
										)}

										{connected ? (
											<div className="flex w-full flex-col gap-2">
												<span className="text-[12px] font-medium text-subtle">Next</span>
												<Link
													to={`/servers/${serverID}`}
													className="flex items-center gap-2 text-[12px] text-primary"
												>
													<Tag className="size-[13px]" />
													Add tags so you can filter it in lists
												</Link>
												<Link
													to="/backups"
													className="flex items-center gap-2 text-[12px] text-primary"
												>
													<Archive className="size-[13px]" />
													Set up backups for its volumes or apps
												</Link>
											</div>
										) : (
											<div className="flex w-full flex-col gap-2">
												<span className="flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
													<ChevronDown className="size-[13px]" />
													Not connecting?
												</span>
												<span className="pl-[19px] text-[12px] text-muted-foreground">
													· Check that {displayName} reaches the manager on port 50051.
												</span>
												<span className="pl-[19px] text-[12px] text-muted-foreground">
													· Follow the agent log:{" "}
													{installMode === "docker"
														? "docker logs -f dockeeper-agent"
														: "journalctl -u dockeeper-agent -f"}
												</span>
											</div>
										)}
									</StepShell>
								</>
							)}
						</div>

						<div className="flex h-[63.5px] shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-border px-6">
							<Button variant="ghost" className="h-9 px-3.5" onClick={() => onOpenChange(false)}>
								Close
							</Button>
							{!serverID ? (
								<Button
									className="h-9 px-3.5"
									onClick={handleProvision}
									disabled={!name.trim() || provision.isPending}
								>
									{provision.isPending && <LoaderCircle className="size-4 animate-spin" />}
									Create server
								</Button>
							) : (
								<Button
									className="h-9 px-3.5"
									disabled={!connected}
									onClick={() => navigate(`/servers/${serverID}`, { replace: true })}
								>
									Open {displayName}
								</Button>
							)}
						</div>
					</>
				)}
			</SheetContent>
		</Sheet>
	);
}

function StepShell({
	done,
	pending = false,
	children,
}: {
	done: boolean;
	pending?: boolean;
	children: React.ReactNode;
}) {
	return (
		<div className="flex gap-3.5 border-b border-border py-4 last:border-b-0">
			<span
				className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
					done
						? "bg-primary text-primary-foreground"
						: pending
							? "border-2 border-primary text-primary"
							: "border border-border text-muted-foreground"
				}`}
			>
				{done ? (
					<Check className="size-[13px]" />
				) : pending ? (
					<span className="size-1.5 rounded-full bg-primary" />
				) : null}
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-3">{children}</div>
		</div>
	);
}

function InstallOption({
	selected,
	title,
	description,
	icon: Icon,
	onSelect,
}: {
	selected: boolean;
	title: string;
	description: string;
	icon: typeof Terminal;
	onSelect: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onSelect}
			className={`flex flex-1 flex-col gap-1.5 rounded-[10px] p-3 text-left ${
				selected ? "border-[1.5px] border-primary bg-primary/12" : "border border-border"
			}`}
		>
			<span className="flex w-full items-center gap-2">
				<Icon className="size-[15px]" />
				<span className="text-[13px] font-semibold">{title}</span>
				<span className="flex-1" />
				<span
					className={`flex size-4 items-center justify-center rounded-full border-2 ${
						selected ? "border-primary" : "border-muted-foreground"
					}`}
				>
					{selected && <span className="size-2 rounded-full bg-primary" />}
				</span>
			</span>
			<span className="text-[12px] leading-[17px] text-muted-foreground">{description}</span>
		</button>
	);
}

function CommandBlock({
	command,
	loading,
	error,
	onRetry,
	copied,
	onCopy,
}: {
	command?: string;
	loading: boolean;
	error: string;
	onRetry: () => void;
	copied: boolean;
	onCopy: () => void;
}) {
	if (loading) {
		return (
			<div className="flex items-center justify-center rounded-lg border border-border bg-background p-4">
				<LoaderCircle className="size-4 animate-spin text-muted-foreground" />
			</div>
		);
	}

	if (error) {
		return (
			<div className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/[0.08] p-3">
				<span className="text-[12px] text-destructive">{error}</span>
				<Button variant="secondary" size="sm" className="w-fit" onClick={onRetry}>
					Retry
				</Button>
			</div>
		);
	}

	if (!command) return null;

	return (
		<div className="flex min-w-0 items-start gap-2.5 rounded-lg border border-border bg-background p-3 pl-3.5">
			<code className="min-w-0 flex-1 break-all whitespace-pre-wrap font-mono text-[12px] leading-[18px]">
				{maskCommand(command)}
			</code>
			<Button variant="secondary" size="sm" className="h-[30px] gap-2 px-3.5" onClick={onCopy}>
				{copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
				{copied ? "Copied" : "Copy"}
			</Button>
		</div>
	);
}

function Needs() {
	return (
		<div className="flex w-full flex-col gap-2 text-[12px] text-subtle sm:flex-row sm:gap-4">
			<span className="flex items-center gap-1.5">
				<ShieldCheck className="size-3" />
				Token hidden here, included when copied
			</span>
			<span className="flex items-center gap-1.5">
				<ArrowUpRight className="size-3" />
				Needs sudo and outbound TCP to :50051
			</span>
		</div>
	);
}
