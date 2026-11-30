import { CircleCheck, CircleX, RefreshCw, TriangleAlert, type LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";

type ServerStatus = "online" | "degraded" | "offline" | "syncing";

const config: Record<ServerStatus, { icon: LucideIcon; label: string }> = {
	online: { icon: CircleCheck, label: "Online" },
	degraded: { icon: TriangleAlert, label: "Degraded" },
	offline: { icon: CircleX, label: "Offline" },
	syncing: { icon: RefreshCw, label: "Syncing" },
};

function StatusBadge({ status }: { status: ServerStatus }) {
	const { icon: Icon, label } = config[status];
	return (
		<Badge variant={status}>
			<Icon aria-hidden />
			{label}
		</Badge>
	);
}

export { StatusBadge, type ServerStatus };
