import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

interface DockeeperLogoProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
	size?: number;
}

export function DockeeperLogo({ size = 32, className, ...props }: DockeeperLogoProps) {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 32 32"
			width={size}
			height={size}
			role="img"
			aria-label="Dockeeper"
			className={cn("shrink-0 text-primary", className)}
			{...props}
		>
			<path
				d="M0 0h17.295v9.996h-17.295zM4.321 11.002h12.974v9.996h-12.974zM8.653 22.004h8.642v9.996h-8.642zM18.166 0c7.637 0 13.834 7.164 13.834 16 0 8.836-6.197 16-13.834 16z"
				fill="currentColor"
			/>
		</svg>
	);
}
