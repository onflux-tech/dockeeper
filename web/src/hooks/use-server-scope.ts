import { useLocation } from "react-router";
import { useServers } from "./use-servers";

export function useServerScope() {
	const { pathname } = useLocation();
	const match = pathname.match(/^\/servers\/([^/]+)/);
	const serverId = match && match[1] !== "create" ? match[1] : undefined;
	const { data: servers } = useServers(!!serverId);
	const server = servers?.find((item) => item.id === serverId);

	return { serverId, serverName: server?.name || server?.hostname };
}
