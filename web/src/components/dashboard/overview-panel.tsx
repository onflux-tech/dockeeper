import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

interface OverviewPanelProps {
	title: string;
	count?: number | string;
	linkLabel?: string;
	linkHref?: string;
	children: ReactNode;
	className?: string;
}

export function OverviewPanel({
	title,
	count,
	linkLabel,
	linkHref,
	children,
	className,
}: OverviewPanelProps) {
	return (
		<section className={cn("overflow-hidden rounded-xl border bg-card", className)}>
			<header className="flex h-[52px] items-center gap-2.5 border-b border-border px-5">
				<h2 className="text-[15px] font-semibold">{title}</h2>
				{count !== undefined ? (
					<span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
						{count}
					</span>
				) : null}
				<span className="flex-1" />
				{linkLabel && linkHref ? (
					<Link to={linkHref} className="text-[13px] text-muted-foreground hover:text-foreground">
						{linkLabel}
					</Link>
				) : null}
			</header>
			<div className="px-5 py-4">{children}</div>
		</section>
	);
}
