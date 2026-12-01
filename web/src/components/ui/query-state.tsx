import type { ReactNode } from "react";
import { Inbox, LoaderCircle, RefreshCw, TriangleAlert, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type QueryStateVariant = "loading" | "empty" | "error";
type QueryStateTone = "neutral" | "success";

type QueryStateProps = {
	variant: QueryStateVariant;
	title: string;
	description?: ReactNode;
	descriptionClassName?: string;
	icon?: LucideIcon;
	iconTileClassName?: string;
	tone?: QueryStateTone;
	action?: ReactNode;
	onRetry?: () => void;
	retryLabel?: string;
	retrying?: boolean;
	caption?: boolean;
	footer?: ReactNode;
	framed?: boolean;
	className?: string;
	children?: ReactNode;
};

const skeletonWidths = ["w-1/2", "w-5/6", "w-2/3", "w-full"];

function QueryState({
	variant,
	title,
	description,
	descriptionClassName,
	icon,
	iconTileClassName,
	tone = "neutral",
	action,
	onRetry,
	retryLabel = "Retry",
	retrying = false,
	caption = true,
	footer,
	framed = false,
	className,
	children,
}: QueryStateProps) {
	if (variant === "loading") {
		return (
			<div
				data-slot="query-state"
				data-variant={variant}
				role="status"
				aria-busy="true"
				aria-live="polite"
				aria-label={title}
				className={cn(
					"flex w-full flex-col",
					framed && "rounded-xl border border-dashed border-border",
					className,
				)}
			>
				<div
					data-slot="query-state-content"
					className={cn("flex w-full flex-col", framed && "p-6")}
				>
					{children ?? (
						<div className="flex w-full flex-col gap-2.5" aria-hidden="true">
							{skeletonWidths.map((width) => (
								<Skeleton key={width} className={cn("h-9", width)} />
							))}
						</div>
					)}
				</div>
				{caption ? (
					<div className="flex items-center gap-1.5 border-t border-border px-3 py-2 text-[11px] text-subtle">
						<LoaderCircle className="size-3 animate-spin" aria-hidden />
						{title}
					</div>
				) : null}
			</div>
		);
	}

	const isError = variant === "error";
	const Icon = icon ?? (isError ? TriangleAlert : Inbox);

	return (
		<div
			data-slot="query-state"
			data-variant={variant}
			role={isError ? "alert" : undefined}
			className={cn(
				"flex w-full flex-col items-center justify-center gap-2.5 text-center",
				framed && "rounded-xl border border-dashed border-border p-6",
				className,
			)}
		>
			<span
				className={cn(
					"flex size-10 shrink-0 items-center justify-center rounded-[10px]",
					isError
						? "bg-destructive/12 text-destructive"
						: tone === "success"
							? "bg-primary/12 text-primary"
							: "border border-border bg-secondary text-muted-foreground",
					iconTileClassName,
				)}
			>
				<Icon className="size-[18px]" aria-hidden />
			</span>
			<p className="text-sm font-semibold">{title}</p>
			{description ? (
				<div
					className={cn(
						"max-w-[300px] text-xs leading-[17px] text-muted-foreground",
						descriptionClassName,
					)}
				>
					{description}
				</div>
			) : null}
			{isError && (onRetry || action) ? (
				<div className="flex items-center justify-center gap-2">
					{onRetry ? (
						<Button variant="secondary" type="button" onClick={onRetry} disabled={retrying}>
							{retrying ? (
								<LoaderCircle className="animate-spin" aria-hidden />
							) : (
								<RefreshCw aria-hidden />
							)}
							{retrying ? "Retrying…" : retryLabel}
						</Button>
					) : null}
					{action}
				</div>
			) : null}
			{!isError && action ? action : null}
			{footer ? <div className="text-[11px] text-subtle">{footer}</div> : null}
		</div>
	);
}

export { QueryState, type QueryStateProps, type QueryStateTone, type QueryStateVariant };
