import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster(props: ToasterProps) {
	return (
		<Sonner
			theme="dark"
			className="toaster group"
			toastOptions={{
				classNames: {
					toast: "rounded-[10px] border border-border p-3.5 gap-3 shadow-toast",
					title: "text-sm font-medium",
					description: "text-xs text-subtle",
					actionButton: "text-sm font-semibold text-primary",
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
