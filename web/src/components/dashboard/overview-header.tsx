import type { ReactNode } from "react";
import { CalendarClock, Check, Plus } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { OVERVIEW_RANGES, rangeTriggerLabel, type OverviewRange } from "@/lib/overview";

interface OverviewHeaderProps {
	title: string;
	subtitle: ReactNode;
	range: OverviewRange;
	onRangeChange: (range: OverviewRange) => void;
	canManageServers: boolean;
	firstRun: boolean;
}

export function OverviewHeader({
	title,
	subtitle,
	range,
	onRangeChange,
	canManageServers,
	firstRun,
}: OverviewHeaderProps) {
	return (
		<header className="flex flex-wrap items-end justify-between gap-6">
			<div className="flex flex-col gap-1.5">
				<h1 className="text-[28px] leading-none font-semibold tracking-[-0.6px]">{title}</h1>
				<div className="text-[15px] text-muted-foreground">{subtitle}</div>
			</div>
			{!firstRun ? (
				<div className="flex items-center gap-2">
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="ghost" size="sm">
								<CalendarClock aria-hidden />
								{rangeTriggerLabel(range)}
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="w-64">
							<DropdownMenuLabel>Show the last</DropdownMenuLabel>
							{OVERVIEW_RANGES.map((option) => (
								<DropdownMenuItem key={option.value} onSelect={() => onRangeChange(option.value)}>
									<span className="flex-1">{option.label}</span>
									{range === option.value ? <Check aria-hidden /> : null}
								</DropdownMenuItem>
							))}
							<DropdownMenuSeparator />
							<p className="px-2 py-1.5 text-[11px] leading-[16px] text-subtle">
								Changes the backup count, firing alerts and Activity. Raw metrics are kept 7 days.
							</p>
						</DropdownMenuContent>
					</DropdownMenu>
					{canManageServers ? (
						<Button variant="secondary" size="sm" asChild>
							<Link to="/servers/create">
								<Plus aria-hidden />
								Add server
							</Link>
						</Button>
					) : null}
				</div>
			) : null}
		</header>
	);
}
