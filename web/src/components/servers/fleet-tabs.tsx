import { Link } from "react-router";
import { useHasCapability } from "@/hooks/use-permissions";

export type FleetTabKey =
	| "servers"
	| "containers"
	| "apps"
	| "images"
	| "health-checks"
	| "backups";

export interface FleetTabCounts {
	servers?: number;
	containers?: number;
	apps?: number;
	images?: number;
	healthChecks?: number;
	backups?: number;
}

interface FleetTabsProps {
	active: FleetTabKey;
	counts: FleetTabCounts;
}

export function FleetTabs({ active, counts }: FleetTabsProps) {
	const canViewServers = useHasCapability("servers.view");
	const canViewContainers = useHasCapability("containers.view");
	const canViewApps = useHasCapability("host.apps.view");
	const canViewImages = useHasCapability("images.view");
	const canViewHealth = useHasCapability("health.view");
	const canViewBackups = useHasCapability("backups.view");

	const tabs = [
		{
			key: "servers",
			label: "Servers",
			href: "/servers",
			count: counts.servers,
			allowed: canViewServers,
		},
		{
			key: "containers",
			label: "Containers",
			href: "/containers",
			count: counts.containers,
			allowed: canViewContainers,
		},
		{ key: "apps", label: "Apps", href: "/apps", count: counts.apps, allowed: canViewApps },
		{
			key: "images",
			label: "Images",
			href: "/images",
			count: counts.images,
			allowed: canViewImages,
		},
		{
			key: "health-checks",
			label: "Health checks",
			href: "/health-checks",
			count: counts.healthChecks,
			allowed: canViewHealth,
		},
		{
			key: "backups",
			label: "Backups",
			href: "/backups",
			count: counts.backups,
			allowed: canViewBackups,
		},
	];

	return (
		<nav
			aria-label="Fleet"
			className="flex h-[39.5px] items-center gap-0.5 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
		>
			{tabs
				.filter((tab) => tab.allowed)
				.map((tab) => {
					const isActive = tab.key === active;
					return (
						<Link
							key={tab.key}
							to={tab.href}
							aria-current={isActive ? "page" : undefined}
							className={`flex h-[39px] shrink-0 items-center gap-1.5 border-b-2 px-2.5 whitespace-nowrap ${
								isActive ? "border-primary" : "border-transparent"
							}`}
						>
							<span
								className={
									isActive
										? "text-[13px] font-semibold text-foreground"
										: "text-[13px] font-medium text-muted-foreground"
								}
							>
								{tab.label}
							</span>
							{tab.count !== undefined && (
								<span className="rounded-lg bg-secondary px-1.5 py-px font-mono text-[11px] font-semibold text-muted-foreground">
									{tab.count}
								</span>
							)}
						</Link>
					);
				})}
		</nav>
	);
}
