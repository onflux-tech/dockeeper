import type { ReactNode } from "react";
import {
	Archive,
	ArrowUpRight,
	CalendarClock,
	CircleAlert,
	CircleArrowUp,
	CircleCheck,
	CircleDashed,
	CircleX,
	CloudOff,
	Cpu,
	Download,
	Globe,
	HardDrive,
	History,
	Lock,
	Plus,
	RotateCw,
	Settings,
	Shield,
	Trash2,
	Unplug,
} from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/ui/query-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ImageListItem } from "@/hooks/use-images";
import { formatBytes, relativeTime } from "@/lib/format";
import { formatClock, nextCronOccurrence } from "@/lib/overview";
import type {
	BackupPolicyRecord,
	BackupRecordRecord,
	ContainerRecord,
	ProxyRouteRecord,
	ServerRecord,
	VolumeRecord,
} from "@/types/pocketbase";

function isDanglingImage(image: ImageListItem): boolean {
	if (!Array.isArray(image.tags) || image.tags.length === 0) return true;
	return image.tags.every((tag) => !tag || tag === "<none>:<none>");
}

function containerUsesVolume(container: ContainerRecord, volumeName: string): boolean {
	if (!Array.isArray(container.volumes)) return false;
	return container.volumes.some((entry: unknown) => {
		if (typeof entry === "string") return entry === volumeName;
		if (entry && typeof entry === "object") {
			const record = entry as {
				Source?: unknown;
				Name?: unknown;
				source?: unknown;
				name?: unknown;
			};
			return (
				record.Name === volumeName ||
				record.Source === volumeName ||
				record.name === volumeName ||
				record.source === volumeName
			);
		}
		return false;
	});
}

function clockFromDate(value: string | undefined): string {
	if (!value) return "";
	const normalized = value.includes(" ") ? value.replace(" ", "T") : value;
	const date = new Date(normalized);
	if (Number.isNaN(date.getTime())) return "";
	const hours = String(date.getHours()).padStart(2, "0");
	const minutes = String(date.getMinutes()).padStart(2, "0");
	return `${hours}:${minutes}`;
}

function isLegacyInventoryAgent(version: string | undefined): boolean {
	const clean = (version ?? "").trim().replace(/^v/i, "");
	if (!clean || clean === "dev" || clean === "develop") return false;
	const parts = clean.split(".").map((segment) => Number.parseInt(segment, 10));
	if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return false;
	return parts[0] === 0 && parts[1] < 10;
}

export function ServerOfflineBanner({
	server,
	canViewEvents = true,
}: {
	server: ServerRecord;
	canViewEvents?: boolean;
}) {
	const clock = clockFromDate(server.last_seen);
	const href = canViewEvents ? `/events?server=${server.id}` : "/docs";

	return (
		<div
			role="status"
			className="flex flex-wrap items-center gap-3 rounded-[10px] border border-warning/30 bg-warning/[0.08] px-4 py-3"
		>
			<Unplug className="size-4 shrink-0 text-warning" aria-hidden />
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<p className="text-[13px] leading-[normal] font-semibold text-foreground">
					The agent disconnected{clock ? ` at ${clock}` : ""}
				</p>
				<p className="text-[12px] leading-[normal] text-muted-foreground">
					Everything below is the last report. Actions pause until it reconnects; scheduled backups
					start within 5 min after it does.
				</p>
			</div>
			<Link
				to={href}
				className="inline-flex shrink-0 items-center gap-1 text-[12px] leading-[normal] font-medium text-foreground hover:text-primary"
			>
				Troubleshoot
				<ArrowUpRight className="size-3" aria-hidden />
			</Link>
		</div>
	);
}

export function ProcessesTabState({
	variant,
	server,
	failureCount = 1,
	onRetry,
	onUpdateAgent,
	children,
}: {
	variant: "loading" | "empty" | "error" | "offline";
	server?: ServerRecord;
	failureCount?: number;
	onRetry?: () => void;
	onUpdateAgent?: () => void;
	children?: ReactNode;
}) {
	if (variant === "loading") {
		return (
			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				<QueryState variant="loading" title="Waiting for the first report · every 15 s">
					<div className="flex h-[30px] items-center gap-3 bg-background px-3 text-[11px] font-medium text-subtle">
						<span className="w-11">PID</span>
						<span className="flex-1">Process</span>
						<span className="w-[52px]">CPU avg</span>
						<span className="w-[60px]">Memory</span>
					</div>
					{Array.from({ length: 5 }).map((_, index) => (
						<div
							key={index}
							className="flex h-[30px] items-center gap-3 border-t border-border px-3"
						>
							<Skeleton className="h-2 w-9" />
							<div className="flex-1">
								<Skeleton className="h-2 w-24" />
							</div>
							<Skeleton className="h-2 w-8" />
							<Skeleton className="h-2 w-10" />
						</div>
					))}
				</QueryState>
			</div>
		);
	}

	if (variant === "empty") {
		const legacy = isLegacyInventoryAgent(server?.agent_version);
		const cleanVersion = (server?.agent_version ?? "").trim().replace(/^v/i, "");
		return (
			<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="empty"
					icon={Cpu}
					title={legacy ? "Processes need agent 0.10.0" : "No processes reported yet"}
					description={
						legacy
							? `This server runs agent ${cleanVersion}, which doesn't report host inventory.`
							: "Waiting for host inventory from this server."
					}
					action={
						legacy && onUpdateAgent ? (
							<Button className="h-8 gap-2 px-3.5 text-[13px]" onClick={onUpdateAgent}>
								<CircleArrowUp className="size-3.5" aria-hidden />
								Update agent
							</Button>
						) : undefined
					}
					footer="The first report arrives within 15 s."
				/>
			</div>
		);
	}

	if (variant === "error") {
		return (
			<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="error"
					icon={CircleAlert}
					title="Couldn't load processes"
					description="The manager didn't answer (503). The rest of the page keeps working."
					onRetry={onRetry}
					footer={`Tried ${failureCount} time${failureCount === 1 ? "" : "s"} · realtime resumes on its own`}
				/>
			</div>
		);
	}

	const clock = clockFromDate(server?.last_seen);
	return (
		<div className="overflow-hidden rounded-[10px] border border-border bg-card">
			<div className="flex items-center gap-2 border-b border-warning/20 bg-warning/[0.08] px-3 py-2 text-[12px] text-muted-foreground">
				<History className="size-[13px] shrink-0 text-warning" aria-hidden />
				<span>Last report{clock ? ` ${clock}` : ""} · may have changed since</span>
			</div>
			<div className="opacity-55">{children}</div>
			<div className="flex items-center gap-1.5 border-t border-border px-3 py-2 text-[11px] text-subtle">
				<Lock className="size-3 shrink-0" aria-hidden />
				<span>Restart on owning apps pauses until it reconnects</span>
			</div>
		</div>
	);
}

const PROXY_KINDS = ["traefik", "nginx", "caddy", "haproxy", "envoy"];

const OFFLINE_ROUTE_STATUS: Record<ProxyRouteRecord["status"], string> = {
	healthy: "Active",
	degraded: "Degraded",
	unknown: "Unknown",
};

export function NetworkProxyTabState({
	variant,
	server,
	routes = [],
	totalRoutes = 0,
	permissionDenied = false,
	onRetry,
}: {
	variant: "loading" | "empty" | "error" | "offline";
	server?: ServerRecord;
	routes?: ProxyRouteRecord[];
	totalRoutes?: number;
	permissionDenied?: boolean;
	onRetry?: () => void;
}) {
	if (variant === "loading") {
		return (
			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				<QueryState variant="loading" title="Probing internet, DNS and gateway">
					<div className="grid grid-cols-3 gap-2 p-3">
						{["Internet", "DNS", "Gateway"].map((label) => (
							<div
								key={label}
								className="flex flex-col gap-1.5 rounded-[8px] border border-border p-2"
							>
								<span className="text-[11px] font-medium text-subtle">{label}</span>
								<Skeleton className="h-3.5 w-full rounded-[3px]" />
							</div>
						))}
					</div>
					{Array.from({ length: 3 }).map((_, index) => (
						<div
							key={index}
							className="flex h-[32px] items-center gap-3 border-t border-border px-3"
						>
							<Skeleton className="h-2 w-28" />
							<Skeleton className="h-2 w-16" />
							<Skeleton className="h-2 w-10" />
						</div>
					))}
				</QueryState>
			</div>
		);
	}

	if (variant === "empty") {
		return (
			<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="empty"
					icon={Globe}
					title="No proxy detected"
					description="Dockeeper looks for these among host apps and Traefik's API."
					action={
						<div className="flex flex-wrap items-center justify-center gap-1.5">
							{PROXY_KINDS.map((kind) => (
								<span
									key={kind}
									className="rounded-[5px] border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
								>
									{kind}
								</span>
							))}
						</div>
					}
					footer="Connectivity probes keep running every minute."
				/>
			</div>
		);
	}

	if (variant === "error") {
		if (permissionDenied) {
			return (
				<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
					<QueryState
						variant="empty"
						icon={Lock}
						iconTileClassName="border-0 bg-secondary"
						title="You can't see proxy routes"
						description="Your role is missing proxies.view. Connectivity stays visible."
						action={
							<span className="inline-flex items-center gap-1.5 rounded-[6px] border border-border px-2 py-[3px] font-mono text-[12px] text-muted-foreground">
								<Shield className="size-3" aria-hidden />
								proxies.view
							</span>
						}
						footer="Ask a workspace admin to add it to your group in Settings › Groups."
					/>
				</div>
			);
		}
		return (
			<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="error"
					title="Couldn't load proxy routes"
					description="The manager didn't answer. Connectivity stays visible."
					onRetry={onRetry}
				/>
			</div>
		);
	}

	const probeClock = clockFromDate(server?.connectivity_checked_at || server?.last_seen);
	const details = server?.connectivity_details;
	const probes = [
		{ label: "Internet", detail: details?.internet },
		{ label: "DNS", detail: details?.dns },
		{ label: "Gateway", detail: details?.gateway },
	];

	return (
		<div className="overflow-hidden rounded-[10px] border border-border bg-card">
			<div className="flex items-center gap-2 border-b border-warning/20 bg-warning/[0.08] px-3 py-2 text-[12px] text-muted-foreground">
				<History className="size-[13px] shrink-0 text-warning" aria-hidden />
				<span>No probe{probeClock ? ` since ${probeClock}` : ""}</span>
			</div>
			<div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-3">
				{probes.map((probe) => (
					<div
						key={probe.label}
						className="flex flex-col gap-1 rounded-[8px] border border-border p-2"
					>
						<span className="text-[11px] font-medium text-subtle">{probe.label}</span>
						<span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
							{probe.detail ? (
								<>
									{probe.detail.ok ? (
										<CircleCheck className="size-3 text-primary" aria-hidden />
									) : (
										<CircleX className="size-3 text-destructive" aria-hidden />
									)}
									{probe.detail.ok ? `${probe.detail.ms} ms` : "failed"}
								</>
							) : (
								<>
									<CircleDashed className="size-3 text-subtle" aria-hidden />
									unknown
								</>
							)}
						</span>
					</div>
				))}
			</div>
			{routes.length > 0 ? (
				<div className="opacity-55">
					{routes.slice(0, 4).map((route) => (
						<div
							key={route.id}
							className="flex h-[32px] items-center gap-2 border-t border-border px-3 text-[12px]"
						>
							<span className="truncate font-medium text-foreground">
								{route.hosts?.[0] || route.name}
							</span>
							<span className="flex-1" />
							<span className="size-1.5 rounded-full bg-subtle" />
							<span className="text-[11px] text-muted-foreground">
								{OFFLINE_ROUTE_STATUS[route.status] ?? "Unknown"}
							</span>
						</div>
					))}
				</div>
			) : null}
			<div className="flex items-center gap-1.5 border-t border-border px-3 py-2 text-[11px] text-subtle">
				<History className="size-3 shrink-0" aria-hidden />
				<span>
					Routes{probeClock ? ` as of ${probeClock}` : ""} · {totalRoutes} total
				</span>
			</div>
		</div>
	);
}

export function StorageTabState({
	variant,
	server,
	images = [],
	errorTitle = "Prune failed",
	errorMessage,
	canManageVolumes = false,
	onNewVolume,
	onRetry,
}: {
	variant: "loading" | "empty" | "error" | "offline";
	server?: ServerRecord;
	images?: ImageListItem[];
	errorTitle?: string;
	errorMessage?: string;
	canManageVolumes?: boolean;
	onNewVolume?: () => void;
	onRetry?: () => void;
}) {
	if (variant === "loading") {
		return (
			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				<QueryState variant="loading" title="Loading volumes and images">
					<div className="grid grid-cols-2 gap-3 p-3">
						{["Disk /", "Disk /data"].map((label) => (
							<div key={label} className="flex flex-col gap-1.5">
								<span className="text-[11px] font-medium text-subtle">{label}</span>
								<Skeleton className="h-2 w-full rounded-[4px]" />
								<Skeleton className="h-1.5 w-16 rounded-[3px]" />
							</div>
						))}
					</div>
					{Array.from({ length: 3 }).map((_, index) => (
						<div
							key={index}
							className="flex h-[34px] items-center gap-2.5 border-t border-border px-3"
						>
							<Skeleton className="size-[22px] rounded-[6px]" />
							<div className="flex flex-1 flex-col gap-1">
								<Skeleton className="h-2 w-24" />
								<Skeleton className="h-1.5 w-14" />
							</div>
							<Skeleton className="h-2 w-12" />
						</div>
					))}
				</QueryState>
			</div>
		);
	}

	if (variant === "empty") {
		return (
			<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="empty"
					icon={HardDrive}
					title="No volumes yet"
					description="Volumes made by containers, compose or by hand show up here."
					action={
						canManageVolumes && onNewVolume ? (
							<Button
								variant="secondary"
								className="h-8 gap-2 px-3.5 text-[13px]"
								onClick={onNewVolume}
							>
								<Plus className="size-3.5" aria-hidden />
								New volume
							</Button>
						) : undefined
					}
				/>
			</div>
		);
	}

	if (variant === "error") {
		return (
			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				<div className="flex items-center gap-2 px-3.5 py-3">
					<span className="text-[13px] font-semibold">Images</span>
					<span className="rounded-[8px] bg-secondary px-1.5 py-px font-mono text-[11px] font-semibold text-muted-foreground">
						{images.length}
					</span>
				</div>
				<div className="flex flex-col gap-1.5 border-l-2 border-destructive bg-destructive/[0.06] px-3.5 py-2.5">
					<div className="flex items-center gap-1.5">
						<CircleX className="size-[13px] shrink-0 text-destructive" aria-hidden />
						<span className="flex-1 text-[13px] font-semibold">{errorTitle}</span>
						{onRetry ? (
							<button
								type="button"
								onClick={onRetry}
								className="text-[12px] font-medium text-primary hover:underline"
							>
								Try again
							</button>
						) : null}
					</div>
					<p className="font-mono text-[11px] text-muted-foreground">
						{errorMessage || "Couldn't load volumes and images."}
					</p>
				</div>
				{images.length > 0 ? (
					<div className="border-t border-border">
						{images.slice(0, 3).map((image) => {
							const tags = Array.isArray(image.tags) ? image.tags : [];
							const dangling = isDanglingImage(image);
							const firstTag = typeof tags[0] === "string" ? tags[0] : "";
							const label = dangling
								? `<none> ${image.image_id.replace(/^sha256:/, "").slice(0, 8)}`
								: firstTag;
							const chip = dangling ? "dangling" : image.in_use ? "in use" : "unused";
							return (
								<div
									key={image.id}
									className="flex h-[34px] items-center gap-2 border-t border-border px-3.5 first:border-t-0"
								>
									<span className="truncate font-mono text-[12px] text-muted-foreground">
										{label}
									</span>
									<span className="shrink-0 rounded-[5px] border border-border px-1.5 py-px text-[11px] text-subtle">
										{chip}
									</span>
									<span className="flex-1" />
									<span className="shrink-0 font-mono text-[12px] text-muted-foreground">
										{formatBytes(image.size)}
									</span>
								</div>
							);
						})}
					</div>
				) : null}
			</div>
		);
	}

	const clock = clockFromDate(server?.last_seen);
	const serverName = server?.name || "Server";
	const danglingCount = images.filter(isDanglingImage).length;
	return (
		<div className="overflow-hidden rounded-[10px] border border-border bg-card">
			<div className="flex items-center gap-2 border-b border-warning/20 bg-warning/[0.08] px-3 py-2 text-[12px] text-muted-foreground">
				<History className="size-[13px] shrink-0 text-warning" aria-hidden />
				<span>Sizes and usage{clock ? ` as of ${clock}` : ""}</span>
			</div>
			<div className="flex flex-wrap items-center gap-2 p-3">
				<Tooltip>
					<TooltipTrigger asChild>
						<span className="inline-flex">
							<Button
								variant="secondary"
								size="sm"
								disabled
								className="h-[30px] gap-1.5 text-[12px]"
							>
								<Trash2 className="size-3" aria-hidden />
								{danglingCount > 0 ? `Prune ${danglingCount} dangling` : "Prune dangling"}
							</Button>
						</span>
					</TooltipTrigger>
					<TooltipContent>{serverName} is offline</TooltipContent>
				</Tooltip>
				<Tooltip>
					<TooltipTrigger asChild>
						<span className="inline-flex">
							<Button variant="outline" size="sm" disabled className="h-[30px] gap-1.5 text-[12px]">
								<Download className="size-3" aria-hidden />
								Pull
							</Button>
						</span>
					</TooltipTrigger>
					<TooltipContent>{serverName} is offline</TooltipContent>
				</Tooltip>
			</div>
			{images.length > 0 ? (
				<div className="opacity-55">
					{images.slice(0, 4).map((image) => {
						const tag =
							Array.isArray(image.tags) && typeof image.tags[0] === "string"
								? image.tags[0]
								: image.image_id.slice(0, 12);
						return (
							<div
								key={image.id}
								className="flex h-[32px] items-center gap-2 border-t border-border px-3 font-mono text-[12px]"
							>
								<span className="truncate text-foreground">{tag}</span>
								<span className="flex-1" />
								<span className="text-[11px] text-muted-foreground">{formatBytes(image.size)}</span>
							</div>
						);
					})}
				</div>
			) : null}
		</div>
	);
}

export function BackupsTabState({
	variant,
	server,
	volumes = [],
	containers = [],
	policies = [],
	records = [],
	s3Missing = [],
	canManageBackups = false,
	onNewPolicy,
	onRetry,
}: {
	variant: "loading" | "empty" | "error" | "offline";
	server?: ServerRecord;
	volumes?: VolumeRecord[];
	containers?: ContainerRecord[];
	policies?: BackupPolicyRecord[];
	records?: BackupRecordRecord[];
	s3Missing?: string[];
	canManageBackups?: boolean;
	onNewPolicy?: () => void;
	onRetry?: () => void;
}) {
	if (variant === "loading") {
		return (
			<div className="overflow-hidden rounded-[10px] border border-border bg-card">
				<QueryState variant="loading" title="Loading policies and runs">
					<div className="grid grid-cols-3 gap-2 p-3">
						{Array.from({ length: 3 }).map((_, index) => (
							<div
								key={index}
								className="flex flex-col gap-1.5 rounded-[8px] border border-border p-2"
							>
								<Skeleton className="h-1.5 w-12 rounded-[3px]" />
								<Skeleton className="h-3 w-7 rounded-[3px]" />
							</div>
						))}
					</div>
					{Array.from({ length: 3 }).map((_, index) => (
						<div
							key={index}
							className="flex h-[36px] items-center gap-2.5 border-t border-border px-3"
						>
							<Skeleton className="size-[22px] rounded-[6px]" />
							<div className="flex flex-1 flex-col gap-1">
								<Skeleton className="h-2 w-24" />
								<Skeleton className="h-1.5 w-16" />
							</div>
							<Skeleton className="h-4 w-7 rounded-[8px]" />
						</div>
					))}
				</QueryState>
			</div>
		);
	}

	if (variant === "empty") {
		const inUse = volumes.filter((volume) => volume.in_use);
		const suggestion = inUse[0]?.name || volumes[0]?.name;
		const usedBy = suggestion
			? containers.find((container) => containerUsesVolume(container, suggestion))?.name
			: undefined;
		return (
			<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="empty"
					icon={Archive}
					title="No backup policies"
					description={`0 of ${inUse.length} volumes in use are protected.`}
					action={
						canManageBackups && onNewPolicy ? (
							<Button className="h-8 gap-2 px-3.5 text-[13px]" onClick={onNewPolicy}>
								<Plus className="size-3.5" aria-hidden />
								New policy
							</Button>
						) : undefined
					}
					footer={
						suggestion ? (
							<span className="inline-flex flex-wrap items-center justify-center gap-1.5">
								<span>Start with</span>
								<code className="font-mono font-medium text-foreground">{suggestion}</code>
								{usedBy ? <span className="text-subtle">· used by {usedBy}</span> : null}
							</span>
						) : undefined
					}
				/>
			</div>
		);
	}

	if (variant === "error") {
		if (s3Missing.length > 0) {
			return (
				<div className="flex min-h-[236px] flex-col items-center justify-center gap-2.5 rounded-[10px] border border-border bg-card px-5 py-6 text-center">
					<span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-warning/12 text-warning">
						<CloudOff className="size-[18px]" aria-hidden />
					</span>
					<p className="text-sm font-semibold">S3 isn&apos;t configured</p>
					<p className="max-w-[300px] text-xs leading-[17px] text-muted-foreground">
						Policies can&apos;t run without an endpoint and keys. Scheduled runs are skipped and
						leave no record.
					</p>
					<Button variant="secondary" className="h-8 gap-2 px-3.5 text-[13px]" asChild>
						<Link to="/settings?tab=system">
							<Settings className="size-3.5" aria-hidden />
							Open settings
						</Link>
					</Button>
					<p className="text-[11px] text-subtle">
						missing <span className="font-mono text-muted-foreground">{s3Missing.join(" · ")}</span>
					</p>
				</div>
			);
		}
		return (
			<div className="flex min-h-[236px] items-center justify-center rounded-[10px] border border-border bg-card px-5 py-6">
				<QueryState
					variant="error"
					title="Couldn't load backups"
					description="The manager didn't answer."
					onRetry={onRetry}
				/>
			</div>
		);
	}

	const clock = clockFromDate(server?.last_seen);
	const latestPolicy = policies.find((policy) => policy.enabled) ?? policies[0];
	const failedRecord = records.find((record) => record.status === "failed");
	const nextRun = latestPolicy?.schedule
		? nextCronOccurrence(latestPolicy.schedule, new Date())
		: null;
	const targetLabel = latestPolicy
		? latestPolicy.volume || latestPolicy.app_name || "Scheduled backup"
		: "Scheduled backups";

	return (
		<div className="overflow-hidden rounded-[10px] border border-border bg-card">
			<div className="flex items-center gap-2 border-b border-warning/20 bg-warning/[0.08] px-3 py-2 text-[12px] text-muted-foreground">
				<History className="size-[13px] shrink-0 text-warning" aria-hidden />
				<span>Agent offline{clock ? ` since ${clock}` : ""}</span>
			</div>
			<div className="flex items-start gap-2.5 p-3">
				<span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-border bg-secondary">
					<CalendarClock className="size-3.5 text-muted-foreground" aria-hidden />
				</span>
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					<p className="text-[13px] font-semibold">
						{nextRun ? `${formatClock(nextRun)} · ${targetLabel}` : targetLabel}
					</p>
					<p className="text-[12px] leading-[17px] text-muted-foreground">
						Starts within 5 min after the agent reconnects. Nothing runs while it&apos;s away.
					</p>
				</div>
			</div>
			{failedRecord ? (
				<div className="flex items-center gap-2 border-t border-border px-3 py-2.5">
					<CircleX className="size-[13px] shrink-0 text-destructive" aria-hidden />
					<span className="text-[12px] font-medium">
						{failedRecord.volume_name || failedRecord.app_name || "backup"}
					</span>
					<span className="text-[11px] text-subtle">
						{failedRecord.started_at ? `failed ${relativeTime(failedRecord.started_at)}` : "failed"}
					</span>
					<span className="flex-1" />
					<Button variant="outline" size="xs" disabled className="h-[26px] gap-1 text-[11px]">
						<RotateCw className="size-[11px]" aria-hidden />
						Retry
					</Button>
				</div>
			) : null}
			<div className="flex items-center gap-1.5 border-t border-border px-3 py-2 text-[11px] text-subtle">
				<Lock className="size-3 shrink-0" aria-hidden />
				<span>Back up now and restore pause while offline</span>
			</div>
		</div>
	);
}
