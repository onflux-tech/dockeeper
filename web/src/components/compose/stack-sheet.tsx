import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
	AlertTriangle,
	Boxes,
	CheckCircle,
	ChevronDown,
	ChevronUp,
	Copy,
	Download,
	FileCode,
	HardDrive,
	Layers,
	Link as LinkIcon,
	ListFilter,
	Loader2,
	MoreHorizontal,
	Network,
	Play,
	Save,
	ScrollText,
	Square,
	Terminal,
	Trash2,
	Undo2,
	Unplug,
	X,
} from "lucide-react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QueryState } from "@/components/ui/query-state";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { LogViewer } from "@/components/container/log-viewer";
import { MultiLogViewer } from "@/components/multi-log-viewer";
import {
	streamComposeOp,
	useComposeStack,
	useDeleteStack,
	useUpdateStack,
	useValidateCompose,
	type ComposeOutputEvent,
	type ComposeStackSummary,
	type ValidationError,
} from "@/hooks/use-compose";
import { useCollection } from "@/hooks/use-collection";
import { useHasCapability } from "@/hooks/use-permissions";
import { formatBytes, relativeTime } from "@/lib/format";
import { eqFilter } from "@/lib/pocketbase-filters";
import { cn } from "@/lib/utils";
import type { ContainerRecord } from "@/types/pocketbase";

export type StackSheetTab = "services" | "compose" | "logs" | "output";

interface StackSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	stacks: ComposeStackSummary[];
	selectedStack: ComposeStackSummary | null;
	onSelectStack: (stack: ComposeStackSummary | null) => void;
	serverNameMap?: Map<string, string>;
	serverOnlineMap?: Map<string, boolean>;
	initialOp?: { stackId: string; op: "up" | "pull" | "down"; nonce: number } | null;
}

interface ParsedComposeSections {
	services: string[];
	volumes: string[];
	networks: string[];
}

function parseComposeTopLevelKeys(yaml: string): ParsedComposeSections {
	const result: ParsedComposeSections = { services: [], volumes: [], networks: [] };
	if (!yaml.trim()) return result;

	let section: keyof ParsedComposeSections | null = null;
	for (const rawLine of yaml.split("\n")) {
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;

		if (!rawLine.startsWith(" ") && !rawLine.startsWith("\t")) {
			if (trimmed.startsWith("services:")) section = "services";
			else if (trimmed.startsWith("volumes:")) section = "volumes";
			else if (trimmed.startsWith("networks:")) section = "networks";
			else section = null;
			continue;
		}

		if (section) {
			const match = rawLine.match(/^ {2}([A-Za-z0-9_.-]+):/);
			if (match && !result[section].includes(match[1])) {
				result[section].push(match[1]);
			}
		}
	}
	return result;
}

const statusVariant: Record<string, "default" | "secondary" | "destructive"> = {
	running: "default",
	stopped: "secondary",
	partial: "destructive",
};

interface StackDownConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	stackName: string;
	serverName: string;
	servicesCount: number;
	onConfirm: () => void;
}

export function StackDownConfirmDialog({
	open,
	onOpenChange,
	stackName,
	serverName,
	servicesCount,
	onConfirm,
}: StackDownConfirmDialogProps) {
	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<AlertDialogContent className="bg-[#111413] p-[22px] rounded-[12px]">
				<AlertDialogHeader>
					<AlertDialogTitle>Run compose down on {stackName}?</AlertDialogTitle>
					<AlertDialogDescription asChild>
						<div className="space-y-2 text-xs text-muted-foreground">
							<p>
								{serverName} · {servicesCount} service{servicesCount === 1 ? "" : "s"}
							</p>
							<p>
								Stops and removes the stack containers and default networks. Volumes stay on the
								host. Up brings everything back from the saved file.
							</p>
						</div>
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onConfirm}>
						Run down
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

interface StackDeleteConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	stackName: string;
	serverName: string;
	source: "managed" | "imported";
	isPending?: boolean;
	onConfirm: () => void;
}

export function StackDeleteConfirmDialog({
	open,
	onOpenChange,
	stackName,
	serverName,
	source,
	isPending = false,
	onConfirm,
}: StackDeleteConfirmDialogProps) {
	return (
		<AlertDialog open={open} onOpenChange={onOpenChange}>
			<AlertDialogContent className="bg-[#111413] p-[22px] rounded-[12px]">
				<AlertDialogHeader>
					<AlertDialogTitle>Delete the {stackName} stack?</AlertDialogTitle>
					<AlertDialogDescription asChild>
						<div className="space-y-2 text-xs text-muted-foreground">
							<p>
								{serverName} · {source}
							</p>
							<p>
								Dockeeper runs compose down, then deletes the stack and its saved compose file.
								Volumes stay on the host. This can&apos;t be undone.
							</p>
						</div>
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onConfirm} disabled={isPending}>
						Delete stack
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

export function StackSheet({
	open,
	onOpenChange,
	stacks,
	selectedStack,
	onSelectStack,
	serverNameMap,
	serverOnlineMap,
	initialOp,
}: StackSheetProps) {
	const [activeTab, setActiveTab] = useState<StackSheetTab>("services");
	const [yaml, setYaml] = useState("");
	const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
	const [validationValid, setValidationValid] = useState<boolean | null>(null);
	const [logs, setLogs] = useState<string[]>([]);
	const [opRunning, setOpRunning] = useState(false);
	const [lastOp, setLastOp] = useState<"up" | "down" | "pull" | null>(null);
	const [lastExitCode, setLastExitCode] = useState<number | null>(null);
	const [downOpen, setDownOpen] = useState(false);
	const [deleteOpen, setDeleteOpen] = useState(false);

	const abortRef = useRef<AbortController | null>(null);
	const logsEndRef = useRef<HTMLDivElement>(null);
	const lastHandledNonceRef = useRef<number | null>(null);

	const canManage = useHasCapability("compose.manage");
	const updateMut = useUpdateStack();
	const deleteMut = useDeleteStack();
	const validateMut = useValidateCompose();

	const currentIndex = selectedStack ? stacks.findIndex((s) => s.id === selectedStack.id) : -1;
	const isRemoved = !!selectedStack && currentIndex === -1 && open;
	const listStack = currentIndex >= 0 ? stacks[currentIndex] : selectedStack;
	const targetId = open && !isRemoved ? listStack?.id : undefined;

	const detailQuery = useComposeStack(targetId);
	const activeStack = isRemoved
		? (listStack ?? undefined)
		: (detailQuery.data ?? listStack ?? undefined);
	const serverOnline = activeStack ? (serverOnlineMap?.get(activeStack.server) ?? true) : true;
	const serverName = activeStack
		? (serverNameMap?.get(activeStack.server) ?? activeStack.server)
		: "";
	const isImported = activeStack?.source === "imported";
	const savedYaml = detailQuery.data?.yaml_content ?? "";
	const dirty = !isImported && yaml !== savedYaml;
	const editedLineCount = useMemo(() => {
		if (!dirty) return 0;
		const a = savedYaml.split("\n");
		const b = yaml.split("\n");
		const maxLen = Math.max(a.length, b.length);
		let diff = 0;
		for (let i = 0; i < maxLen; i += 1) {
			if (a[i] !== b[i]) diff += 1;
		}
		return diff;
	}, [dirty, savedYaml, yaml]);

	const canViewContainers = useHasCapability("containers.view");
	const containersQuery = useCollection("containers", {
		filter: targetId ? eqFilter("compose_stack", targetId) : undefined,
		perPage: 100,
		enabled: canViewContainers && !!targetId && open,
	});

	const stackContainers = useMemo(
		() => (containersQuery.data?.items ?? []) as ContainerRecord[],
		[containersQuery.data?.items],
	);
	const containerIds = useMemo(() => stackContainers.map((c) => c.id), [stackContainers]);
	const containerLabels = useMemo(() => {
		const map: Record<string, string> = {};
		for (const c of stackContainers) {
			map[c.id] = c.name;
		}
		return map;
	}, [stackContainers]);

	const parsedCompose = useMemo(() => parseComposeTopLevelKeys(savedYaml), [savedYaml]);

	useEffect(() => {
		setYaml(savedYaml);
		setValidationErrors([]);
		setValidationValid(null);
	}, [savedYaml, targetId]);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
			abortRef.current = null;
		};
	}, [targetId, open]);

	useEffect(() => {
		setLogs([]);
		setOpRunning(false);
		setLastOp(null);
		setLastExitCode(null);
	}, [targetId]);

	useEffect(() => {
		logsEndRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [logs]);

	const stepPrev = useCallback(() => {
		if (currentIndex > 0) {
			onSelectStack(stacks[currentIndex - 1]);
		}
	}, [currentIndex, onSelectStack, stacks]);

	const stepNext = useCallback(() => {
		if (currentIndex >= 0 && currentIndex < stacks.length - 1) {
			onSelectStack(stacks[currentIndex + 1]);
		} else if (isRemoved && stacks.length > 0) {
			onSelectStack(stacks[0]);
		}
	}, [currentIndex, isRemoved, onSelectStack, stacks]);

	useEffect(() => {
		if (!open) return;
		function onKeyDown(e: KeyboardEvent) {
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
			if (e.key === "ArrowUp") {
				e.preventDefault();
				stepPrev();
			} else if (e.key === "ArrowDown") {
				e.preventDefault();
				stepNext();
			}
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [open, stepPrev, stepNext]);

	const executeOp = useCallback(
		async (stackId: string, op: "up" | "down" | "pull", yamlToCheck?: string) => {
			if (op === "up" && yamlToCheck?.trim()) {
				try {
					const result = await validateMut.mutateAsync(yamlToCheck);
					if (!result.valid) {
						setValidationErrors(result.errors ?? []);
						setValidationValid(false);
						setActiveTab("compose");
						toast.error("Fix validation errors before deploying");
						return;
					}
					setValidationErrors([]);
					setValidationValid(true);
				} catch {
					return;
				}
			}

			setActiveTab("output");
			setOpRunning(true);
			setLastOp(op);
			setLastExitCode(null);
			setLogs([`>>> compose ${op}`]);

			const ctrl = new AbortController();
			abortRef.current = ctrl;

			try {
				await streamComposeOp(
					stackId,
					op,
					(ev: ComposeOutputEvent) => {
						if (ev.line) {
							setLogs((prev) => [...prev, ev.line!]);
						}
						if (ev.error) {
							setLogs((prev) => [...prev, `ERROR: ${ev.error}`]);
						}
						if (ev.done) {
							const code = ev.exit_code ?? 0;
							setLastExitCode(code);
							setLogs((prev) => [
								...prev,
								code === 0
									? `✓ compose ${op} completed`
									: `✗ compose ${op} exited with code ${code}`,
							]);
						}
					},
					ctrl.signal,
				);
			} catch (err) {
				if ((err as Error).name !== "AbortError") {
					setLastExitCode(1);
					toast.error(`Compose ${op} failed: ${(err as Error).message}`);
					setLogs((prev) => [...prev, `FATAL: ${(err as Error).message}`]);
				}
			} finally {
				setOpRunning(false);
				abortRef.current = null;
			}
		},
		[validateMut],
	);

	useEffect(() => {
		if (!open || !initialOp || !activeStack) return;
		if (initialOp.stackId !== activeStack.id) return;
		if (lastHandledNonceRef.current === initialOp.nonce) return;
		lastHandledNonceRef.current = initialOp.nonce;
		void executeOp(activeStack.id, initialOp.op, initialOp.op === "up" ? savedYaml : undefined);
	}, [open, initialOp, activeStack, savedYaml, executeOp]);

	const handleHeaderUp = () => {
		if (!activeStack) return;
		if (dirty) {
			toast.error("Save or discard your YAML edits before running Up, or use Save and up.");
			return;
		}
		void executeOp(activeStack.id, "up", isImported ? undefined : savedYaml);
	};

	const handleValidate = async () => {
		if (!yaml.trim()) return;
		try {
			const result = await validateMut.mutateAsync(yaml);
			setValidationErrors(result.errors ?? []);
			setValidationValid(result.valid);
			if (result.valid) {
				toast.success("YAML is valid");
			}
		} catch {
			void 0;
		}
	};

	const handleSave = async () => {
		if (!activeStack || !dirty || isImported) return;
		try {
			await updateMut.mutateAsync({ id: activeStack.id, yaml_content: yaml });
		} catch {
			void 0;
		}
	};

	const handleSaveAndUp = async () => {
		if (!activeStack || isImported) return;
		if (yaml.trim()) {
			try {
				const result = await validateMut.mutateAsync(yaml);
				if (!result.valid) {
					setValidationErrors(result.errors ?? []);
					setValidationValid(false);
					toast.error("Fix validation errors before deploying");
					return;
				}
				setValidationErrors([]);
				setValidationValid(true);
			} catch {
				return;
			}
		}
		if (dirty) {
			try {
				await updateMut.mutateAsync({ id: activeStack.id, yaml_content: yaml });
			} catch {
				return;
			}
		}
		await executeOp(activeStack.id, "up");
	};

	const handleCopyLink = () => {
		if (!activeStack) return;
		const url = `${window.location.origin}/servers/${activeStack.server}/compose?stack=${activeStack.id}`;
		void navigator.clipboard.writeText(url);
		toast.success("Stack link copied");
	};

	const handleCopyYaml = () => {
		if (!savedYaml.trim()) {
			toast.error("No compose YAML available to copy");
			return;
		}
		void navigator.clipboard.writeText(savedYaml);
		toast.success("Compose YAML copied");
	};

	const handleDownloadYaml = () => {
		if (!activeStack || !savedYaml.trim()) return;
		const blob = new Blob([savedYaml], { type: "text/yaml;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const a = document.createElement("a");
		a.href = url;
		a.download = `${activeStack.name}-docker-compose.yml`;
		a.click();
		URL.revokeObjectURL(url);
	};

	const handleCopyOutput = () => {
		if (logs.length === 0) return;
		void navigator.clipboard.writeText(logs.join("\n"));
		toast.success("Output copied");
	};

	const handleConfirmDelete = () => {
		if (!activeStack) return;
		deleteMut.mutate(activeStack.id, {
			onSuccess: () => {
				setDeleteOpen(false);
				onOpenChange(false);
				onSelectStack(null);
			},
		});
	};

	const actionsDisabled = !canManage || !serverOnline || isRemoved || opRunning;

	const tabs: Array<{ key: StackSheetTab; label: string; icon: React.ReactNode }> = [
		{ key: "services", label: "Services", icon: <Boxes className="h-3.5 w-3.5" /> },
		{ key: "compose", label: "Compose file", icon: <FileCode className="h-3.5 w-3.5" /> },
		{ key: "logs", label: "Logs", icon: <ScrollText className="h-3.5 w-3.5" /> },
		{ key: "output", label: "Output", icon: <Terminal className="h-3.5 w-3.5" /> },
	];

	return (
		<>
			<Sheet open={open} onOpenChange={onOpenChange}>
				<SheetContent
					showCloseButton={false}
					className="flex w-full flex-col gap-0 p-0 sm:max-w-[720px]"
				>
					<SheetTitle className="sr-only">{activeStack?.name ?? "Compose Stack"}</SheetTitle>
					<SheetDescription className="sr-only">Compose stack inspector sheet</SheetDescription>

					<div className="flex items-center justify-between border-b px-4 py-2.5 text-xs text-muted-foreground">
						<div className="flex items-center gap-2">
							<span>
								{currentIndex >= 0
									? `${currentIndex + 1} of ${stacks.length}`
									: `0 of ${stacks.length}`}{" "}
								stacks
							</span>
							<div className="flex items-center gap-0.5">
								<Button
									variant="ghost"
									size="icon"
									className="h-6 w-6"
									onClick={stepPrev}
									disabled={currentIndex <= 0}
									aria-label="Previous stack"
								>
									<ChevronUp className="h-3.5 w-3.5" />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									className="h-6 w-6"
									onClick={stepNext}
									disabled={currentIndex < 0 || currentIndex >= stacks.length - 1}
									aria-label="Next stack"
								>
									<ChevronDown className="h-3.5 w-3.5" />
								</Button>
							</div>
							<span className="hidden sm:inline">· ↑ ↓ steps through the list</span>
						</div>

						<div className="flex items-center gap-2">
							<kbd className="hidden rounded border border-border bg-[#171B19] px-1.5 py-0.5 font-mono text-[11px] text-[#9AA39E] sm:inline-block">
								Esc
							</kbd>
							<Button
								variant="outline"
								size="icon"
								className="h-[30px] w-[30px] rounded-[6px]"
								onClick={() => onOpenChange(false)}
								aria-label="Close sheet"
							>
								<X className="h-[15px] w-[15px]" />
							</Button>
						</div>
					</div>

					{activeStack && (
						<div className="flex flex-col gap-3 border-b px-4 py-3.5">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<div className="flex min-w-0 items-start gap-2.5">
									<div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-muted/40">
										<Layers className="h-4 w-4 text-muted-foreground" />
									</div>
									<div className="min-w-0">
										<div className="flex flex-wrap items-center gap-2">
											<h2 className="truncate text-base font-semibold">{activeStack.name}</h2>
											<Badge
												variant={
													isRemoved
														? "destructive"
														: !serverOnline
															? "secondary"
															: (statusVariant[activeStack.status] ?? "secondary")
												}
											>
												{isRemoved
													? "Deleted"
													: !serverOnline
														? `Last seen ${activeStack.status}`
														: activeStack.status}
											</Badge>
										</div>
										<p className="mt-0.5 truncate text-xs text-muted-foreground">
											{canViewContainers ? stackContainers.length : "—"} container
											{canViewContainers && stackContainers.length === 1 ? "" : "s"} ·{" "}
											{activeStack.services_count} service
											{activeStack.services_count === 1 ? "" : "s"} · {activeStack.source}
										</p>
									</div>
								</div>

								<div className="flex flex-wrap items-center gap-1.5">
									<Button
										variant="outline"
										size="sm"
										className="h-8"
										disabled={actionsDisabled}
										onClick={handleHeaderUp}
									>
										{opRunning && lastOp === "up" ? (
											<Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
										) : (
											<Play className="mr-1.5 h-3.5 w-3.5" />
										)}
										{opRunning && lastOp === "up" ? "Running…" : "Up"}
									</Button>
									<Button
										variant="outline"
										size="sm"
										className="h-8"
										disabled={actionsDisabled}
										onClick={() => void executeOp(activeStack.id, "pull")}
									>
										<Download className="mr-1.5 h-3.5 w-3.5" />
										Pull
									</Button>
									<Button
										variant="outline"
										size="sm"
										className="h-8"
										disabled={actionsDisabled}
										onClick={() => setDownOpen(true)}
									>
										<Square className="mr-1.5 h-3.5 w-3.5" />
										Down
									</Button>
									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<Button
												variant="outline"
												size="icon"
												className="h-8 w-8"
												aria-label="More actions"
											>
												<MoreHorizontal className="h-4 w-4" />
											</Button>
										</DropdownMenuTrigger>
										<DropdownMenuContent align="end">
											<DropdownMenuItem asChild>
												<Link to={`/servers/${activeStack.server}/containers`}>
													<ListFilter className="mr-2 h-4 w-4" />
													Show in Containers
												</Link>
											</DropdownMenuItem>
											<DropdownMenuItem onClick={handleCopyYaml}>
												<Copy className="mr-2 h-4 w-4" />
												Copy compose file
											</DropdownMenuItem>
											{canManage && (
												<>
													<DropdownMenuSeparator />
													<DropdownMenuItem
														disabled={actionsDisabled || deleteMut.isPending}
														onClick={() => setDeleteOpen(true)}
														className="text-destructive focus:text-destructive"
													>
														<Trash2 className="mr-2 h-4 w-4" />
														Delete stack…
													</DropdownMenuItem>
												</>
											)}
										</DropdownMenuContent>
									</DropdownMenu>
								</div>
							</div>

							{!serverOnline && !isRemoved && (
								<div className="flex items-center gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
									<Unplug className="h-3.5 w-3.5 shrink-0" />
									<span>
										{serverName} went offline · showing the last known state. Up, Pull, Down, Logs
										and Output need the agent. The compose file is saved in the manager and stays
										readable.
									</span>
								</div>
							)}

							{isRemoved && (
								<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
									<div>
										<p className="font-medium">{activeStack.name} was deleted</p>
										<p className="text-destructive/80">
											This stack was deleted from Dockeeper while the sheet was open. Its containers
											were removed with it; volumes stay on the host.
										</p>
									</div>
									<div className="flex items-center gap-2">
										{stacks.length > 0 && (
											<Button variant="outline" size="sm" className="h-7" onClick={stepNext}>
												Next stack
											</Button>
										)}
										<Button
											variant="outline"
											size="sm"
											className="h-7"
											onClick={() => onOpenChange(false)}
										>
											Close
										</Button>
									</div>
								</div>
							)}
						</div>
					)}

					<div className="flex items-center gap-1 overflow-x-auto border-b px-4">
						{tabs.map((tab) => {
							const selected = activeTab === tab.key;
							return (
								<button
									key={tab.key}
									type="button"
									role="tab"
									aria-selected={selected}
									onClick={() => setActiveTab(tab.key)}
									className={cn(
										"flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors",
										selected
											? "border-primary text-foreground"
											: "border-transparent text-muted-foreground hover:text-foreground",
									)}
								>
									{tab.icon}
									{tab.label}
									{tab.key === "output" && opRunning && (
										<span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
									)}
								</button>
							);
						})}
					</div>

					<div className="flex-1 overflow-y-auto p-4">
						{!isRemoved && detailQuery.isLoading && !detailQuery.data ? (
							<QueryState variant="loading" title="Loading stack details..." />
						) : !isRemoved && detailQuery.isError && !detailQuery.data ? (
							<QueryState
								variant="error"
								title={`Couldn't load ${activeStack?.name ?? "stack"}`}
								description="The manager didn't answer, so the details can't be shown. The name and status above come from the list."
								onRetry={() => void detailQuery.refetch()}
								framed
							/>
						) : activeTab === "services" && activeStack ? (
							<div className="space-y-5">
								<div className="grid grid-cols-2 gap-3 rounded-lg border bg-card p-3 text-xs sm:grid-cols-4">
									<div>
										<span className="text-muted-foreground">Status</span>
										<p className="mt-0.5 font-medium capitalize">
											{activeStack.status}
											{canViewContainers ? ` · ${stackContainers.length}` : ""}
										</p>
									</div>
									<div>
										<span className="text-muted-foreground">Source</span>
										<p className="mt-0.5 font-medium">
											{isImported ? "Imported from host" : "Managed in Dockeeper"}
										</p>
									</div>
									<div>
										<span className="text-muted-foreground">Deployed</span>
										<p className="mt-0.5 font-medium">
											{activeStack.deployed_at ? relativeTime(activeStack.deployed_at) : "never"}
										</p>
									</div>
									<div>
										<span className="text-muted-foreground">File saved</span>
										<p className="mt-0.5 font-medium">
											{detailQuery.data?.updated ? relativeTime(detailQuery.data.updated) : "—"}
										</p>
									</div>
								</div>

								<div className="space-y-2">
									<h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
										Containers ({canViewContainers ? stackContainers.length : "—"})
									</h3>
									{!canViewContainers ? (
										<QueryState
											variant="error"
											title="Couldn't load containers"
											description="Missing containers.view"
											framed
										/>
									) : containersQuery.isLoading ? (
										<QueryState variant="loading" title="Loading containers..." />
									) : containersQuery.isError ? (
										<QueryState
											variant="error"
											title="Couldn't load containers"
											description="Failed to fetch containers for this stack."
											onRetry={() => void containersQuery.refetch()}
											framed
										/>
									) : stackContainers.length === 0 ? (
										<QueryState
											variant="empty"
											title="No containers running"
											description="Run Up to create and start containers for this stack."
											framed
										/>
									) : (
										<div className="divide-y rounded-lg border">
											{stackContainers.map((c) => (
												<div
													key={c.id}
													className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
												>
													<div className="min-w-0">
														<div className="flex items-center gap-2">
															<span className="truncate font-medium">{c.name}</span>
															{c.compose_service && (
																<Badge variant="outline" className="text-[10px]">
																	service {c.compose_service}
																</Badge>
															)}
														</div>
														<p className="truncate font-mono text-[11px] text-muted-foreground">
															{c.image}
														</p>
													</div>
													<div className="flex items-center gap-3">
														<Badge
															variant={c.status === "running" ? "default" : "secondary"}
															className="text-[10px]"
														>
															{c.status}
														</Badge>
														<span className="w-12 text-right font-mono text-[11px] text-muted-foreground">
															{c.current_cpu > 0 ? `${c.current_cpu.toFixed(1)}%` : "—"}
														</span>
														<span className="w-16 text-right font-mono text-[11px] text-muted-foreground">
															{c.current_ram > 0 ? formatBytes(c.current_ram) : "—"}
														</span>
													</div>
												</div>
											))}
										</div>
									)}
								</div>

								<div className="space-y-2">
									<h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
										Defined in the compose file
									</h3>
									<div className="grid gap-3 sm:grid-cols-3">
										<div className="rounded-lg border p-3 text-xs">
											<div className="flex items-center gap-1.5 text-muted-foreground">
												<Boxes className="h-3.5 w-3.5" />
												<span>Services · {parsedCompose.services.length}</span>
											</div>
											<div className="mt-2 flex flex-wrap gap-1">
												{parsedCompose.services.length > 0 ? (
													parsedCompose.services.map((svc) => (
														<Badge key={svc} variant="secondary" className="font-mono text-[10px]">
															{svc}
														</Badge>
													))
												) : (
													<span className="text-muted-foreground">—</span>
												)}
											</div>
										</div>

										<div className="rounded-lg border p-3 text-xs">
											<div className="flex items-center gap-1.5 text-muted-foreground">
												<HardDrive className="h-3.5 w-3.5" />
												<span>Volumes · {parsedCompose.volumes.length}</span>
											</div>
											<div className="mt-2 flex flex-wrap gap-1">
												{parsedCompose.volumes.length > 0 ? (
													parsedCompose.volumes.map((vol) => (
														<Badge key={vol} variant="secondary" className="font-mono text-[10px]">
															{vol}
														</Badge>
													))
												) : (
													<span className="text-muted-foreground">—</span>
												)}
											</div>
										</div>

										<div className="rounded-lg border p-3 text-xs">
											<div className="flex items-center gap-1.5 text-muted-foreground">
												<Network className="h-3.5 w-3.5" />
												<span>Networks · {parsedCompose.networks.length}</span>
											</div>
											<div className="mt-2 flex flex-wrap gap-1">
												{parsedCompose.networks.length > 0 ? (
													parsedCompose.networks.map((net) => (
														<Badge key={net} variant="secondary" className="font-mono text-[10px]">
															{net}
														</Badge>
													))
												) : (
													<span className="text-muted-foreground">—</span>
												)}
											</div>
										</div>
									</div>
								</div>

								<div className="flex items-center justify-end gap-2 border-t pt-3">
									<Button variant="outline" size="sm" onClick={handleCopyLink}>
										<LinkIcon className="mr-1.5 h-3.5 w-3.5" />
										Copy link
									</Button>
									<Button
										variant="outline"
										size="sm"
										onClick={handleDownloadYaml}
										disabled={!savedYaml.trim()}
										title={!savedYaml.trim() ? "No compose YAML available" : undefined}
									>
										<Download className="mr-1.5 h-3.5 w-3.5" />
										Download YAML
									</Button>
								</div>
							</div>
						) : activeTab === "compose" && activeStack ? (
							<div className="space-y-3">
								{isImported && (
									<div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
										<AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" />
										<span>
											Imported from host — Up, Pull and Down use the compose file on the host. Edit
											on the host or recreate as a managed stack to edit here.
										</span>
									</div>
								)}

								<div className="flex flex-wrap items-center justify-between gap-2">
									<div className="flex items-center gap-2 text-xs text-muted-foreground">
										<FileCode className="h-3.5 w-3.5" />
										<span className="font-medium text-foreground">docker-compose.yml</span>
										{dirty && (
											<Badge variant="outline" className="text-[10px] text-warning border-warning">
												Edited · {editedLineCount} line{editedLineCount === 1 ? "" : "s"}
											</Badge>
										)}
									</div>
									<div className="flex flex-wrap items-center gap-2">
										{!isImported && canManage && dirty && (
											<Button
												variant="outline"
												size="sm"
												onClick={() => {
													setYaml(savedYaml);
													setValidationErrors([]);
													setValidationValid(null);
												}}
											>
												<Undo2 className="mr-1.5 h-3.5 w-3.5" />
												Discard
											</Button>
										)}
										<Button
											variant="outline"
											size="sm"
											onClick={() => void handleValidate()}
											disabled={!yaml.trim() || validateMut.isPending}
										>
											{validateMut.isPending ? (
												<Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
											) : validationValid === true ? (
												<CheckCircle className="mr-1.5 h-3.5 w-3.5 text-success" />
											) : validationValid === false ? (
												<AlertTriangle className="mr-1.5 h-3.5 w-3.5 text-destructive" />
											) : null}
											Validate
										</Button>
										{!isImported && canManage && (
											<>
												<Button
													variant="outline"
													size="sm"
													onClick={() => void handleSave()}
													disabled={!dirty || updateMut.isPending}
												>
													{updateMut.isPending ? (
														<Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
													) : (
														<Save className="mr-1.5 h-3.5 w-3.5" />
													)}
													Save
												</Button>
												<Button
													size="sm"
													onClick={() => void handleSaveAndUp()}
													disabled={
														!yaml.trim() ||
														!serverOnline ||
														opRunning ||
														updateMut.isPending ||
														validateMut.isPending
													}
												>
													<Play className="mr-1.5 h-3.5 w-3.5" />
													Save and up
												</Button>
											</>
										)}
									</div>
								</div>

								{isImported && !savedYaml.trim() ? (
									<QueryState
										variant="empty"
										title="No compose YAML cached for this imported stack."
										description="The compose file lives on the host and could not be cached."
										framed
									/>
								) : (
									<Textarea
										aria-label="Compose YAML editor"
										value={yaml}
										readOnly={isImported || !canManage}
										onChange={(e) => {
											if (isImported || !canManage) return;
											setYaml(e.target.value);
											setValidationValid(null);
											setValidationErrors([]);
										}}
										className="min-h-80 font-mono text-xs leading-relaxed"
										spellCheck={false}
									/>
								)}

								{validationErrors.length > 0 && (
									<div className="rounded-md border border-destructive/50 bg-destructive/5 p-3">
										<p className="mb-1.5 text-xs font-medium text-destructive">
											{validationErrors.length} problem
											{validationErrors.length === 1 ? "" : "s"} · Up is blocked until it&apos;s
											fixed
										</p>
										<ul className="space-y-1">
											{validationErrors.map((err, i) => (
												<li key={i} className="text-xs text-destructive/80">
													{err.line > 0 && (
														<span className="font-mono text-destructive/60">Line {err.line}: </span>
													)}
													{err.message}
												</li>
											))}
										</ul>
									</div>
								)}
							</div>
						) : activeTab === "logs" && activeStack ? (
							!serverOnline ? (
								<QueryState
									variant="empty"
									title="Server is offline"
									description={`Logs need the agent and stay off until ${serverName} reconnects.`}
									framed
								/>
							) : !canViewContainers ? (
								<QueryState
									variant="error"
									title="Couldn't load containers"
									description="Missing containers.view"
									framed
								/>
							) : stackContainers.length === 0 ? (
								<QueryState
									variant="empty"
									title="No containers in this stack"
									description="Start the stack with Up to stream service logs."
									framed
								/>
							) : stackContainers.length === 1 ? (
								<LogViewer
									containerId={stackContainers[0].id}
									containerName={stackContainers[0].name}
								/>
							) : (
								<div className="space-y-3">
									{stackContainers.length > 6 && (
										<div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
											Streaming the first 6 of {stackContainers.length} containers in Multi-Logs.
										</div>
									)}
									<MultiLogViewer
										containerIds={containerIds.slice(0, 6)}
										containerLabels={containerLabels}
										searchPlaceholder="Search all services"
									/>
								</div>
							)
						) : (
							<div className="space-y-3">
								<div className="flex items-center justify-between">
									<div className="text-xs text-muted-foreground">
										{lastOp ? (
											<span>
												compose {lastOp} ·{" "}
												{opRunning
													? "running"
													: lastExitCode === 0
														? "finished · exit 0"
														: `failed · exit ${lastExitCode ?? 1}`}
											</span>
										) : (
											<span>No compose operation run in this session yet.</span>
										)}
									</div>
									<Button
										variant="outline"
										size="sm"
										onClick={handleCopyOutput}
										disabled={logs.length === 0}
									>
										<Copy className="mr-1.5 h-3.5 w-3.5" />
										Copy output
									</Button>
								</div>

								{logs.length === 0 ? (
									<QueryState
										variant="empty"
										title="No output yet"
										description="Run Up, Pull, or Down to stream compose command output here."
										framed
									/>
								) : (
									<div className="max-h-96 overflow-y-auto rounded-md border bg-muted/30 p-3 font-mono text-xs leading-relaxed">
										{logs.map((line, i) => (
											<div key={i}>{line}</div>
										))}
										<div ref={logsEndRef} />
									</div>
								)}
							</div>
						)}
					</div>
				</SheetContent>
			</Sheet>

			{activeStack && (
				<>
					<StackDownConfirmDialog
						open={downOpen}
						onOpenChange={setDownOpen}
						stackName={activeStack.name}
						serverName={serverName}
						servicesCount={activeStack.services_count}
						onConfirm={() => {
							setDownOpen(false);
							void executeOp(activeStack.id, "down");
						}}
					/>

					<StackDeleteConfirmDialog
						open={deleteOpen}
						onOpenChange={setDeleteOpen}
						stackName={activeStack.name}
						serverName={serverName}
						source={activeStack.source}
						isPending={deleteMut.isPending}
						onConfirm={handleConfirmDelete}
					/>
				</>
			)}
		</>
	);
}
