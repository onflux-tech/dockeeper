import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

interface OverviewPanelProps {
	title: string;
	count?: number | string;
	linkLabel?: string;
	linkHref?: string;
	rightLabel?: string;
	children: ReactNode;
	className?: string;
}

export function OverviewPanel({
	title,
	count,
	linkLabel,
	linkHref,
	rightLabel,
	children,
	className,
}: OverviewPanelProps) {
	return (
		<section className={cn("overflow-hidden rounded-xl border bg-card", className)}>
			<header className="flex h-[52px] items-center gap-2 px-5">
				<h2 className="text-[15px] font-semibold">{title}</h2>
				{count !== undefined ? (
					<span className="flex h-5 items-center rounded-[10px] bg-secondary px-[7px] font-mono text-[12px] font-semibold text-muted-foreground">
						{count}
					</span>
				) : null}
				<span className="flex-1" />
				{rightLabel ? <span className="text-[12px] text-subtle">{rightLabel}</span> : null}
				{linkLabel && linkHref ? (
					<Link
						to={linkHref}
						className="flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground"
					>
						{linkLabel}
						<ArrowRight className="size-3.5" aria-hidden />
					</Link>
				) : null}
			</header>
			{children}
		</section>
	);
}
