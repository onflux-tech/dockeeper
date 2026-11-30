import type { ReactNode } from "react";

interface PageHeaderProps {
	title: string;
	subtitle?: ReactNode;
	actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
	return (
		<header className="flex flex-wrap items-end justify-between gap-4">
			<div className="flex flex-col gap-1.5">
				<h1 className="text-[28px] leading-[normal] font-semibold tracking-[-0.6px]">{title}</h1>
				{subtitle ? (
					<div className="text-[15px] leading-[normal] text-muted-foreground">{subtitle}</div>
				) : null}
			</div>
			{actions ? <div className="flex items-center gap-2">{actions}</div> : null}
		</header>
	);
}
