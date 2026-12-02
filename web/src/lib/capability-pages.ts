const PAGE_NAMES: Record<string, string> = {
	servers: "Servers",
	"host.apps": "Apps",
	containers: "Containers",
	images: "Images",
	compose: "Stacks",
	networks: "Network",
	volumes: "Storage",
	proxies: "Proxies",
	alerts: "Alerts",
	health: "Health checks",
	backups: "Backups",
	settings: "Settings",
	audit: "Audit log",
	users: "Users",
	events: "Activity",
	notifications: "Notifications",
	traefik: "Traefik",
	batch: "Batch jobs",
	tags: "Tags",
};

export function capabilityPageName(capability: string): string {
	const domain = capability.replace(/\.(view|manage)$/, "");
	return PAGE_NAMES[domain] ?? "this page";
}
