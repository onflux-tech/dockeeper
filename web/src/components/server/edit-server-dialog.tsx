import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TagSelector } from "@/components/tag-selector";
import { useUpdateServer } from "@/hooks/use-servers";
import { cn } from "@/lib/utils";
import type { ServerRecord } from "@/types/pocketbase";

const DAY_MS = 86_400_000;

interface EditServerDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	server: ServerRecord;
}

export function EditServerDialog({ open, onOpenChange, server }: EditServerDialogProps) {
	const [name, setName] = useState(server.name ?? "");
	const [description, setDescription] = useState(server.description ?? "");
	const [viewScope, setViewScope] = useState<ServerRecord["view_scope"]>(
		server.view_scope || "auto",
	);
	const [nameError, setNameError] = useState("");
	const [prevOpen, setPrevOpen] = useState(open);
	const [prevServerKey, setPrevServerKey] = useState(
		`${server.id}\0${server.name ?? ""}\0${server.description ?? ""}\0${server.view_scope || "auto"}`,
	);
	const updateMut = useUpdateServer();

	const serverKey = `${server.id}\0${server.name ?? ""}\0${server.description ?? ""}\0${server.view_scope || "auto"}`;
	if (open !== prevOpen || (open && serverKey !== prevServerKey)) {
		setPrevOpen(open);
		setPrevServerKey(serverKey);
		if (open) {
			setName(server.name ?? "");
			setDescription(server.description ?? "");
			setViewScope(server.view_scope || "auto");
			setNameError("");
		}
	}

	const enrolledDays = server.enrolled_at
		? Math.max(
				0,
				Math.floor((new Date().getTime() - new Date(server.enrolled_at).getTime()) / DAY_MS),
			)
		: 0;
	const hasDocker = server.orchestrator !== "none";

	const scopes: { value: ServerRecord["view_scope"]; label: string; sub: string }[] = [
		{
			value: "auto",
			label: "Auto",
			sub: hasDocker
				? "Follows what the agent finds. Docker is running here."
				: "Follows what the agent finds.",
		},
		{ value: "both", label: "Both", sub: "Apps, processes and containers" },
		{ value: "docker", label: "Docker only", sub: "Hides Apps and Processes" },
		{
			value: "server",
			label: "Server apps only",
			sub: "Hides Containers and Docker storage",
		},
	];

	function handleSubmit(e: React.FormEvent) {
		e.preventDefault();

		const trimmed = name.trim();
		if (!trimmed) {
			setNameError("Name is required");
			return;
		}
		setNameError("");

		updateMut.mutate(
			{ id: server.id, name: trimmed, description, view_scope: viewScope },
			{ onSuccess: () => onOpenChange(false) },
		);
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Edit server</DialogTitle>
					<DialogDescription>
						Enrolled {enrolledDays} days ago · agent {server.agent_version}
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="flex flex-col gap-4">
					<div className="flex flex-col gap-1.5">
						<label htmlFor="server-name" className="text-[13px] font-medium">
							Name <span className="text-destructive">*</span>
						</label>
						<Input
							id="server-name"
							value={name}
							onChange={(e) => {
								setName(e.target.value);
								if (nameError) setNameError("");
							}}
							placeholder="Server name"
						/>
						{nameError ? <p className="text-xs text-destructive">{nameError}</p> : null}
					</div>

					<div className="flex flex-col gap-1.5">
						<label htmlFor="server-description" className="text-[13px] font-medium">
							Description
						</label>
						<Textarea
							id="server-description"
							value={description}
							onChange={(e) => setDescription(e.target.value)}
							placeholder="Optional description"
							rows={3}
						/>
					</div>

					<div className="flex flex-col gap-1.5">
						<span className="text-[13px] font-medium">Tags</span>
						<TagSelector resourceType="server" resourceId={server.id} />
					</div>

					<div className="flex flex-col gap-1.5">
						<span className="text-[13px] font-medium">View scope</span>
						<p className="text-[12px] text-subtle">Chooses which tabs this server shows.</p>
						<div role="radiogroup" className="grid grid-cols-2 gap-2">
							{scopes.map((scope) => {
								const selected = viewScope === scope.value;
								return (
									<button
										key={scope.value}
										type="button"
										role="radio"
										aria-checked={selected}
										onClick={() => setViewScope(scope.value)}
										className={cn(
											"flex items-start gap-2.5 rounded-lg border p-3 text-left",
											selected ? "border-primary bg-primary/5" : "border-border",
										)}
									>
										<span
											className={cn(
												"mt-0.5 size-4 shrink-0 rounded-full",
												selected
													? "border-[5px] border-primary bg-transparent"
													: "border border-subtle",
											)}
										/>
										<span className="flex min-w-0 flex-1 flex-col gap-0.5">
											<span className="text-[13px] leading-normal font-medium">{scope.label}</span>
											<span className="text-[12px] leading-normal text-subtle">{scope.sub}</span>
										</span>
									</button>
								);
							})}
						</div>
					</div>

					<DialogFooter>
						<Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
							Cancel
						</Button>
						<Button type="submit" disabled={updateMut.isPending}>
							Save changes
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
