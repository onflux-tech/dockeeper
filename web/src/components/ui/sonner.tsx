import { CircleCheck, CircleX, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster(props: ToasterProps) {
	return (
		<Sonner
			theme="dark"
			className="toaster group"
			icons={{
				success: <CircleCheck className="size-4 text-primary" />,
				error: <CircleX className="size-4 text-destructive" />,
				warning: <TriangleAlert className="size-4 text-warning" />,
				info: <Info className="size-4 text-info" />,
				loading: <LoaderCircle className="size-4 animate-spin text-muted-foreground" />,
			}}
			toastOptions={{
				classNames: {
					toast: "group/toast rounded-[10px]! border! border-border! p-3.5! gap-3! shadow-toast!",
					closeButton:
						"opacity-0! group-hover/toast:opacity-100! focus-visible:opacity-100! [@media(hover:none)]:opacity-100!",
					title: "line-clamp-2 text-sm! leading-[normal]! font-medium! wrap-anywhere",
					description: "line-clamp-3 text-xs! leading-[normal]! text-subtle! wrap-anywhere",
					actionButton:
						"h-auto! bg-transparent! p-0! text-sm! leading-[normal]! font-semibold! text-primary!",
				},
			}}
			style={
				{
					"--normal-bg": "var(--secondary)",
					"--normal-text": "var(--secondary-foreground)",
					"--normal-border": "var(--border)",
					"--width": "360px",
					fontFamily: "var(--font-sans)",
				} as React.CSSProperties
			}
			{...props}
		/>
	);
}

export { Toaster };
