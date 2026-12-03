import { useEffect, useState } from "react";
import {
	Activity,
	Archive,
	ChartColumn,
	CheckCircle2,
	ChevronDown,
	ChevronsUpDown,
	ChevronUp,
	CircleOff,
	Cog,
	HeartPulse,
	Hexagon,
	LayoutDashboard,
	Play,
	RotateCw,
	Square,
	Terminal,
	TriangleAlert,
	Unplug,
	X,
} from "lucide-react";
import { PolicyDialog } from "@/components/backups/policy-dialog";
import { HealthCheckDialog } from "@/components/health-checks/health-check-dialog";
import { HostActionsMenu } from "@/components/server/host-actions-menu";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useTriggerBackup } from "@/hooks/use-backups";
import { useHostAction } from "@/hooks/use-host-actions";
import { useHasCapability } from "@/hooks/use-permissions";
import {
	appHeaderSubtitle,
	matchAppBackupPolicies,
	matchAppBackupRecords,
	matchAppHealthChecks,
} from "@/lib/apps";
import { formatUptime, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	HealthCheckRecord,
	HostAppRecord,
	HostProcessRecord,
	VolumeRecord,
} from "@/types/pocketbase";
import { AppRestoreDialog } from "./app-restore-dialog";
import { AppSheetBackups } from "./app-sheet-backups";
import { AppSheetHealth } from "./app-sheet-health";
import { AppSheetMetrics } from "./app-sheet-metrics";
import { AppSheetOverview } from "./app-sheet-overview";
import { AppSheetProcesses } from "./app-sheet-processes";

export type AppSheetTab = "overview" | "processes" | "metrics" | "health" | "backups";

interface AppSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	apps: HostAppRecord[];
	selectedApp: HostAppRecord | null;
	onSelectApp: (app: HostAppRecord) => void;
	serverNameMap: Map<string, string>;
	serverOnlineMap: Map<string, boolean>;
	processes: HostProcessRecord[];
	healthChecks: HealthCheckRecord[];
	backupPolicies: BackupPolicyRecord[];
	backupRecords: BackupRecordRecord[];
	volumes?: VolumeRecord[];
}

function SourceTileIcon({ source }: { source: HostAppRecord["source"] }) {
	if (source === "pm2") return <Hexagon className="h-[18px] w-[18px] text-muted-foreground" />;
	if (source === "systemd") return <Cog className="h-[18px] w-[18px] text-muted-foreground" />;
	return <Terminal className="h-[18px] w-[18px] text-muted-foreground" />;
}

export function AppSheet({
	open,
	onOpenChange,
	apps,
	selectedApp,
	onSelectApp,
	serverNameMap,
	serverOnlineMap,
	processes,
	healthChecks,
	backupPolicies,
	backupRecords,
	volumes = [],
}: AppSheetProps) {
	const [activeTab, setActiveTab] = useState<AppSheetTab>("overview");
	const [healthDialogOpen, setHealthDialogOpen] = useState(false);
	const [editingCheck, setEditingCheck] = useState<HealthCheckRecord | undefined>(undefined);
	const [policyDialogOpen, setPolicyDialogOpen] = useState(false);
	const [editingPolicy, setEditingPolicy] = useState<BackupPolicyRecord | null>(null);
	const [restoreState, setRestoreState] = useState<{
		record: BackupRecordRecord;
		policy?: BackupPolicyRecord;
	} | null>(null);

	const returnFocus = useReturnFocus();
	const canManageApps = useHasCapability("host.apps.manage");
	const canViewHealth = useHasCapability("health.view");
	const canManageHealth = useHasCapability("health.manage");
	const canViewBackups = useHasCapability("backups.view");
	const canManageBackups = useHasCapability("backups.manage");

	const actionMut = useHostAction();
	const triggerBackupMut = useTriggerBackup();

	const currentIndex = selectedApp ? apps.findIndex((a) => a.id === selectedApp.id) : -1;
	const isRemoved = !!selectedApp && currentIndex === -1 && open;
	const activeApp = currentIndex >= 0 ? apps[currentIndex] : selectedApp;

	const goPrev = () => {
		if (currentIndex > 0) {
			onSelectApp(apps[currentIndex - 1]);
		}
	};
	const goNext = () => {
		if (currentIndex >= 0 && currentIndex < apps.length - 1) {
			onSelectApp(apps[currentIndex + 1]);
		} else if (isRemoved && apps.length > 0) {
			onSelectApp(apps[0]);
		}
	};

	useEffect(() => {
		if (!open) return;
		const onKeyDown = (e: KeyboardEvent) => {
			const tag = (e.target as HTMLElement | null)?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
			if (e.key === "ArrowUp") {
				e.preventDefault();
				if (currentIndex > 0) onSelectApp(apps[currentIndex - 1]);
			} else if (e.key === "ArrowDown") {
				e.preventDefault();
				if (currentIndex >= 0 && currentIndex < apps.length - 1) {
					onSelectApp(apps[currentIndex + 1]);
				}
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [open, currentIndex, apps, onSelectApp]);

	if (!activeApp) return null;

	const serverOnline = serverOnlineMap.get(activeApp.server) ?? false;
	const serverName = serverNameMap.get(activeApp.server) ?? activeApp.server;
	const actionSupported = activeApp.source === "systemd" || activeApp.source === "pm2";
	const actionsDisabledReason = isRemoved
		? "App was removed"
		: !canManageApps
			? "Missing host.apps.manage"
			: !serverOnline
				? "Server is offline"
				: !actionSupported
					? "Read-only process"
					: undefined;

	const appChecks = matchAppHealthChecks(healthChecks, activeApp);
	const appPolicies = matchAppBackupPolicies(backupPolicies, activeApp);
	const appRecords = matchAppBackupRecords(backupRecords, activeApp);
	const appProcesses = processes.filter((p) => p.server === activeApp.server);
	const serverApps = apps.filter((a) => a.server === activeApp.server);

	const uptimeLabel = activeApp.uptime_seconds > 0 ? formatUptime(activeApp.uptime_seconds) : "";
	const headerSubtitle = appHeaderSubtitle(activeApp, uptimeLabel);

	const tabs: { key: AppSheetTab; label: string; icon: typeof LayoutDashboard; count?: number }[] =
		[
			{ key: "overview", label: "Overview", icon: LayoutDashboard },
			{ key: "processes", label: "Processes", icon: Activity, count: activeApp.pids?.length ?? 0 },
			{ key: "metrics", label: "Metrics", icon: ChartColumn },
			{ key: "health", label: "Health", icon: HeartPulse, count: appChecks.length },
			{ key: "backups", label: "Backups", icon: Archive, count: appPolicies.length },
		];

	return (
		<>
			<Sheet open={open} onOpenChange={onOpenChange}>
				<SheetContent
					side="right"
					showCloseButton={false}
					className="flex w-full flex-col gap-0 border-l border-border bg-[#111413] p-0 sm:max-w-[840px]"
					onCloseAutoFocus={returnFocus.onCloseAutoFocus}
				>
					{returnFocus.probe}
					<SheetTitle className="sr-only">{activeApp.name}</SheetTitle>
					<SheetDescription className="sr-only">Application details and actions</SheetDescription>

					<div className="flex flex-col gap-3.5 border-b border-border px-5 pt-3.5 pb-4">
						<div className="flex items-center gap-2">
							<Button
								type="button"
								variant="outline"
								size="icon"
								className="h-[30px] w-[30px]"
								aria-label="Previous app"
								onClick={goPrev}
								disabled={currentIndex <= 0}
							>
								<ChevronUp className="h-[15px] w-[15px]" />
							</Button>
							<Button
								type="button"
								variant="outline"
								size="icon"
								className="h-[30px] w-[30px]"
								aria-label="Next app"
								onClick={goNext}
								disabled={currentIndex < 0 || currentIndex >= apps.length - 1}
							>
								<ChevronDown className="h-[15px] w-[15px]" />
							</Button>
							<span className="text-xs text-muted-foreground">
								{currentIndex >= 0
									? `${currentIndex + 1} of ${apps.length} · ↑ ↓ to step through`
									: `${apps.length} apps`}
							</span>
							<div className="flex-1" />
							<kbd className="hidden rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline-block">
								Esc
							</kbd>
							<Button
								type="button"
								variant="outline"
								size="icon"
								className="h-[30px] w-[30px]"
								aria-label="Close"
								onClick={() => onOpenChange(false)}
							>
								<X className="h-[15px] w-[15px]" />
							</Button>
						</div>

						<div className="flex flex-wrap items-center gap-3">
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<button
										type="button"
										className="flex items-center gap-2.5 rounded-[10px] border border-border bg-[#0E1110] py-1.5 pr-2.5 pl-1.5 text-left hover:bg-card"
									>
										<div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-card">
											<SourceTileIcon source={activeApp.source} />
										</div>
										<div className="min-w-0">
											<p className="truncate font-mono text-base font-semibold text-foreground">
												{activeApp.name}
											</p>
											<p className="truncate text-[11px] text-muted-foreground">{headerSubtitle}</p>
										</div>
										<ChevronsUpDown className="ml-1 h-[15px] w-[15px] shrink-0 text-muted-foreground" />
									</button>
								</DropdownMenuTrigger>
								<DropdownMenuContent align="start" className="max-h-64 w-72 overflow-y-auto">
									{apps.map((item) => (
										<DropdownMenuItem key={item.id} onClick={() => onSelectApp(item)}>
											<span className="truncate font-mono text-xs">{item.name}</span>
											<span className="ml-auto text-[11px] text-muted-foreground">
												{item.source}
											</span>
										</DropdownMenuItem>
									))}
								</DropdownMenuContent>
							</DropdownMenu>

							{isRemoved ? (
								<span className="inline-flex h-6 items-center gap-1.5 rounded-md bg-destructive/15 px-2 text-xs font-medium text-destructive">
									<CircleOff className="h-3 w-3" />
									Removed
								</span>
							) : !serverOnline ? (
								<span className="inline-flex h-6 items-center gap-1.5 rounded-md bg-secondary px-2 text-xs font-medium text-muted-foreground">
									<Unplug className="h-3 w-3" />
									Last seen {activeApp.status}
								</span>
							) : (
								<span
									className={cn(
										"inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium capitalize",
										activeApp.status === "running"
											? "bg-primary/15 text-primary"
											: activeApp.status === "failed"
												? "bg-destructive/15 text-destructive"
												: "bg-secondary text-muted-foreground",
									)}
								>
									<CheckCircle2 className="h-3 w-3" />
									{activeApp.status}
								</span>
							)}

							<div className="flex-1" />

							<div className="flex items-center gap-2">
								{activeApp.status === "running" ? (
									<>
										<TooltipProvider>
											<Tooltip>
												<TooltipTrigger asChild>
													<span className="inline-flex">
														<Button
															type="button"
															variant="outline"
															size="sm"
															className="h-8 gap-2 bg-card"
															disabled={!!actionsDisabledReason || actionMut.isPending}
															onClick={() =>
																actionMut.mutate({
																	serverID: activeApp.server,
																	source: activeApp.source,
																	name: activeApp.name,
																	action: "restart",
																})
															}
														>
															<RotateCw className="h-4 w-4" />
															Restart
														</Button>
													</span>
												</TooltipTrigger>
												{actionsDisabledReason ? (
													<TooltipContent>{actionsDisabledReason}</TooltipContent>
												) : null}
											</Tooltip>
										</TooltipProvider>
										<TooltipProvider>
											<Tooltip>
												<TooltipTrigger asChild>
													<span className="inline-flex">
														<Button
															type="button"
															variant="outline"
															size="sm"
															className="h-8 gap-2 bg-card"
															disabled={!!actionsDisabledReason || actionMut.isPending}
															onClick={() =>
																actionMut.mutate({
																	serverID: activeApp.server,
																	source: activeApp.source,
																	name: activeApp.name,
																	action: "stop",
																})
															}
														>
															<Square className="h-4 w-4" />
															Stop
														</Button>
													</span>
												</TooltipTrigger>
												{actionsDisabledReason ? (
													<TooltipContent>{actionsDisabledReason}</TooltipContent>
												) : null}
											</Tooltip>
										</TooltipProvider>
									</>
								) : (
									<TooltipProvider>
										<Tooltip>
											<TooltipTrigger asChild>
												<span className="inline-flex">
													<Button
														type="button"
														variant="outline"
														size="sm"
														className="h-8 gap-2 bg-card"
														disabled={!!actionsDisabledReason || actionMut.isPending}
														onClick={() =>
															actionMut.mutate({
																serverID: activeApp.server,
																source: activeApp.source,
																name: activeApp.name,
																action: "start",
															})
														}
													>
														<Play className="h-4 w-4" />
														Start
													</Button>
												</span>
											</TooltipTrigger>
											{actionsDisabledReason ? (
												<TooltipContent>{actionsDisabledReason}</TooltipContent>
											) : null}
										</Tooltip>
									</TooltipProvider>
								)}
								<HostActionsMenu
									serverID={activeApp.server}
									app={activeApp}
									serverOnline={serverOnline && !isRemoved}
								/>
							</div>
						</div>
					</div>

					<nav
						aria-label="App details"
						className="flex h-[41.5px] shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border px-3"
					>
						{tabs.map((tab) => {
							const isActive = activeTab === tab.key;
							return (
								<button
									key={tab.key}
									type="button"
									onClick={() => setActiveTab(tab.key)}
									className={cn(
										"flex h-[41px] shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-[13px] whitespace-nowrap",
										isActive
											? "border-primary font-semibold text-foreground"
											: "border-transparent font-medium text-muted-foreground hover:text-foreground",
									)}
								>
									<tab.icon className="h-3.5 w-3.5" />
									<span>{tab.label}</span>
									{tab.count !== undefined ? (
										<span className="rounded-lg bg-card px-1.5 py-px font-mono text-[11px] text-muted-foreground">
											{tab.count}
										</span>
									) : null}
								</button>
							);
						})}
					</nav>

					<div className="flex-1 overflow-y-auto px-5 py-4">
						{isRemoved ? (
							<div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-destructive/30 bg-destructive/10 p-3.5 text-xs">
								<div className="flex items-start gap-2.5">
									<TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
									<div>
										<p className="font-semibold text-foreground">{activeApp.name} was removed</p>
										<p className="text-muted-foreground">
											It was removed from {serverName} while this sheet was open. Nothing here can
											be changed anymore.
										</p>
									</div>
								</div>
								<div className="flex items-center gap-2">
									{apps.length > 0 ? (
										<Button type="button" size="sm" variant="outline" onClick={goNext}>
											Next app
										</Button>
									) : null}
									<Button
										type="button"
										size="sm"
										variant="ghost"
										onClick={() => onOpenChange(false)}
									>
										Close
									</Button>
								</div>
							</div>
						) : !serverOnline ? (
							<div className="mb-3 flex items-start gap-2.5 rounded-[10px] border border-amber-500/25 bg-amber-500/10 p-3 text-xs">
								<Unplug className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
								<div>
									<p className="font-semibold text-foreground">
										{serverName} is offline
										{activeApp.last_seen ? ` · last seen ${relativeTime(activeApp.last_seen)}` : ""}
										{" · showing the last known state"}
									</p>
									<p className="text-muted-foreground">
										Restart, Stop, health runs and backup actions need the agent and stay off until
										it reconnects.
									</p>
								</div>
							</div>
						) : null}

						{activeTab === "overview" ? (
							<AppSheetOverview
								app={activeApp}
								serverOnline={serverOnline && !isRemoved}
								healthCheck={appChecks[0]}
								backupPolicy={appPolicies[0]}
								backupRecords={appRecords}
								canManageHealth={canManageHealth}
								canManageBackups={canManageBackups}
								onOpenMetrics={() => setActiveTab("metrics")}
								onAddHealthCheck={() => {
									setEditingCheck(undefined);
									setHealthDialogOpen(true);
								}}
								onAddBackupPolicy={() => {
									setEditingPolicy(null);
									setPolicyDialogOpen(true);
								}}
								onEditBackupPolicy={() => {
									setEditingPolicy(appPolicies[0] ?? null);
									setPolicyDialogOpen(true);
								}}
								onTriggerBackup={() => {
									if (appPolicies[0]) triggerBackupMut.mutate(appPolicies[0].id);
								}}
								triggerBackupPending={triggerBackupMut.isPending}
							/>
						) : null}

						{activeTab === "processes" ? (
							<AppSheetProcesses app={activeApp} processes={appProcesses} />
						) : null}

						{activeTab === "metrics" ? <AppSheetMetrics app={activeApp} /> : null}

						{activeTab === "health" ? (
							<AppSheetHealth
								app={activeApp}
								checks={appChecks}
								serverOnline={serverOnline && !isRemoved}
								canViewHealth={canViewHealth}
								canManageHealth={canManageHealth}
								onAddCheck={() => {
									setEditingCheck(undefined);
									setHealthDialogOpen(true);
								}}
								onEditCheck={(check) => {
									setEditingCheck(check);
									setHealthDialogOpen(true);
								}}
							/>
						) : null}

						{activeTab === "backups" ? (
							<AppSheetBackups
								app={activeApp}
								policies={appPolicies}
								records={appRecords}
								serverOnline={serverOnline && !isRemoved}
								canViewBackups={canViewBackups}
								canManageBackups={canManageBackups}
								triggerPending={triggerBackupMut.isPending}
								onTriggerBackup={(policyId) => triggerBackupMut.mutate(policyId)}
								onAddPolicy={() => {
									setEditingPolicy(null);
									setPolicyDialogOpen(true);
								}}
								onEditPolicy={(policy) => {
									setEditingPolicy(policy);
									setPolicyDialogOpen(true);
								}}
								onRestoreRecord={(record, policy) => setRestoreState({ record, policy })}
							/>
						) : null}
					</div>
				</SheetContent>
			</Sheet>

			{healthDialogOpen ? (
				<HealthCheckDialog
					key={`${activeApp.id}-health-${editingCheck?.id ?? "new"}`}
					open={healthDialogOpen}
					onOpenChange={setHealthDialogOpen}
					check={editingCheck}
					serverID={activeApp.server}
					initialTargetType="host_app"
					initialAppSource={activeApp.source}
					initialAppName={activeApp.name}
					initialPort={activeApp.ports?.[0]}
					initialName={`${activeApp.name} check`}
				/>
			) : null}

			{policyDialogOpen ? (
				<PolicyDialog
					key={`${activeApp.id}-policy-${editingPolicy?.id ?? "new"}`}
					open={policyDialogOpen}
					onOpenChange={setPolicyDialogOpen}
					serverID={activeApp.server}
					volumes={volumes}
					hostApps={serverApps}
					editPolicy={editingPolicy}
					initialTargetType="host_app"
					initialAppSource={activeApp.source}
					initialAppName={activeApp.name}
				/>
			) : null}

			{restoreState ? (
				<AppRestoreDialog
					key={`${activeApp.id}-restore-${restoreState.record.id}`}
					open
					onOpenChange={(nextOpen) => {
						if (!nextOpen) setRestoreState(null);
					}}
					app={activeApp}
					serverName={serverName}
					serverOnline={serverOnline && !isRemoved}
					canManageBackups={canManageBackups}
					policy={restoreState.policy}
					records={appRecords}
					initialRecordId={restoreState.record.id}
				/>
			) : null}
		</>
	);
}
