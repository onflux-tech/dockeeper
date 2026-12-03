import { CircleX } from "lucide-react";

export function PanelError({
	title,
	message,
	onRetry,
}: {
	title: string;
	message: string;
	onRetry?: () => void;
}) {
	return (
		<div
			role="alert"
			className="flex flex-col gap-1.5 border-t border-l-2 border-t-border border-l-destructive bg-destructive/6 px-3.5 py-2.5"
		>
			<div className="flex items-center gap-1.5">
				<CircleX className="size-[13px] shrink-0 text-destructive" aria-hidden />
				<span className="flex-1 text-[13px] font-semibold">{title}</span>
				{onRetry ? (
					<button
						type="button"
						className="rounded-sm text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
						onClick={onRetry}
					>
						Try again
					</button>
				) : null}
			</div>
			<p className="font-mono text-[11px] wrap-anywhere text-muted-foreground">{message}</p>
		</div>
	);
}
