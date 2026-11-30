import { RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatClock } from "@/lib/overview";

interface OverviewBannerProps {
	staleAt: number | null;
	onRetry: () => void;
	retrying: boolean;
}

export function OverviewBanner({ staleAt, onRetry, retrying }: OverviewBannerProps) {
	if (staleAt === null) return null;

	return (
		<div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/12 px-4 py-2.5">
			<TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden />
			<span className="flex-1 text-sm">
				Couldn&apos;t refresh · showing data from {formatClock(staleAt)}
			</span>
			<Button variant="ghost" size="sm" onClick={onRetry} disabled={retrying}>
				<RefreshCw aria-hidden />
				Retry
			</Button>
		</div>
	);
}
