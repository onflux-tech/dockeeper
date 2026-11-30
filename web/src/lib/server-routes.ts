export type ServerResource = "networks" | "volumes" | "compose" | "proxies";

const RESOURCE_BY_PATH: Record<string, ServerResource> = {
	"/networks": "networks",
	"/volumes": "volumes",
	"/compose": "compose",
	"/proxies": "proxies",
	"/traefik": "proxies",
};

export function serverResourcePath(serverId: string, resource: ServerResource): string {
	return `/servers/${encodeURIComponent(serverId)}/${resource}`;
}

export function serverScopedHref(href: string): string {
	const [path, query = ""] = href.split("?");
	const resource = RESOURCE_BY_PATH[path];
	if (!resource) return href;

	const params = new URLSearchParams(query);
	const serverId = params.get("server");
	if (!serverId) return href;

	params.delete("server");
	const remaining = params.toString();
	return `${serverResourcePath(serverId, resource)}${remaining ? `?${remaining}` : ""}`;
}

export function composeReturnPath(serverId?: string): string {
	return serverId ? serverResourcePath(serverId, "compose") : "/servers";
}

export function proxyRouteKey(serverId: string, search: string): string {
	return `${serverId}:${search}`;
}
