import { useLocation } from "react-router";
import { useHasCapability } from "@/hooks/use-permissions";
import { useServers } from "./use-servers";

export function useServerScope() {
	const { pathname } = useLocation();
	const canSeeServers = useHasCapability("servers.view");
	const match = pathname.match(/^\/servers\/([^/]+)/);
	const serverId = match && match[1] !== "create" ? match[1] : undefined;
	const { data: servers } = useServers(!!serverId && canSeeServers);
	const server = servers?.find((item) => item.id === serverId);

	return { serverId, serverName: server?.name || server?.hostname };
}
