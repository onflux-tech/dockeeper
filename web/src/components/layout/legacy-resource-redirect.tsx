import { Navigate, useSearchParams } from "react-router";
import { serverResourcePath, type ServerResource } from "@/lib/server-routes";

export function LegacyResourceRedirect({ resource }: { resource: ServerResource }) {
	const [params] = useSearchParams();
	const serverId = params.get("server");

	if (!serverId) {
		return <Navigate to="/servers" replace />;
	}

	const next = new URLSearchParams(params);
	next.delete("server");
	const query = next.toString();
	const target = serverResourcePath(serverId, resource);

	return <Navigate to={query ? `${target}?${query}` : target} replace />;
}
