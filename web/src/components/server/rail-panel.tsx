import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

const PREVIEW = 5;

export function RailPanel({
	title,
	count,
	action,
	note,
	children,
}: {
	title: string;
	count: number | null;
	action?: ReactNode;
	note?: string;
	children: ReactNode;
}) {
	return (
		<section
			aria-label={title}
			className="flex flex-col overflow-hidden rounded-[10px] border border-border bg-card leading-[normal]"
		>
			<div className="flex items-center gap-2 px-4 py-3.5">
				<h2 className="text-sm font-semibold">{title}</h2>
				{count === null ? null : (
					<span className="rounded-lg bg-secondary px-1.5 py-px font-mono text-[11px] font-semibold text-muted-foreground">
						{count}
					</span>
				)}
				<span className="flex-1" />
				{action}
			</div>
			{note ? <p className="px-4 pb-2.5 text-xs text-subtle">{note}</p> : null}
			{children}
		</section>
	);
}

export function RailRows<T>({
	items,
	empty,
	pending,
	children,
}: {
	items: T[];
	empty: string | null;
	pending: boolean;
	children: (item: T) => ReactNode;
}) {
	const [showAll, setShowAll] = useState(false);

	if (pending) {
		return (
			<div className="flex flex-col gap-2 border-t border-border p-4">
				<Skeleton className="h-4 w-2/3" />
				<Skeleton className="h-4 w-1/2" />
				<Skeleton className="h-4 w-3/5" />
			</div>
		);
	}

	if (items.length === 0) {
		return empty === null ? null : (
			<p className="border-t border-border px-4 py-3 text-xs text-subtle">{empty}</p>
		);
	}

	return (
		<>
			<ul>{(showAll ? items : items.slice(0, PREVIEW)).map(children)}</ul>
			{!showAll && items.length > PREVIEW ? (
				<button
					type="button"
					className="flex h-[35.5px] items-center gap-1 border-t border-border px-4 text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={() => setShowAll(true)}
				>
					Show all {items.length}
					<ChevronDown className="size-[13px]" aria-hidden />
				</button>
			) : null}
		</>
	);
}
