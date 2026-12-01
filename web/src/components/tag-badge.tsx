import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface TagBadgeProps {
	name: string;
	color?: string;
	onRemove?: () => void;
	onClick?: () => void;
	className?: string;
}

export function TagBadge({ name, color = "#6b7280", onRemove, onClick, className }: TagBadgeProps) {
	return (
		<span
			role={onClick ? "button" : undefined}
			tabIndex={onClick ? 0 : undefined}
			onClick={onClick}
			onKeyDown={
				onClick
					? (e) => {
							if (e.key === "Enter" || e.key === " ") {
								e.preventDefault();
								onClick();
							}
						}
					: undefined
			}
			className={cn(
				"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
				onClick && "cursor-pointer hover:opacity-85",
				className,
			)}
			style={{
				backgroundColor: `${color}20`,
				color,
				border: `1px solid ${color}40`,
			}}
		>
			<span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
			{name}
			{onRemove && (
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						onRemove();
					}}
					className="ml-0.5 rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
				>
					<X className="h-2.5 w-2.5" />
				</button>
			)}
		</span>
	);
}
