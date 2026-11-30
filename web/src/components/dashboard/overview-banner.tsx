import { RefreshCw, TriangleAlert } from "lucide-react";
import { formatClock } from "@/lib/overview";

interface OverviewBannerProps {
	staleAt: number | null;
	onRetry: () => void;
	retrying: boolean;
}

export function OverviewBanner({ staleAt, onRetry, retrying }: OverviewBannerProps) {
	if (staleAt === null) return null;

	return (
		<div className="flex items-center gap-2 rounded-lg border border-warning/20 bg-warning/[0.08] px-3 py-2.5">
			<TriangleAlert className="size-[13px] shrink-0 text-warning" aria-hidden />
			<span className="flex-1 text-[12px] text-foreground">
				Couldn&apos;t refresh · showing data from {formatClock(staleAt)}
			</span>
			<RefreshCw className="size-3 text-foreground" aria-hidden />
			<button
				type="button"
				className="text-[12px] font-medium text-foreground hover:text-primary disabled:opacity-50"
				disabled={retrying}
				onClick={onRetry}
			>
				Retry
			</button>
		</div>
	);
}
