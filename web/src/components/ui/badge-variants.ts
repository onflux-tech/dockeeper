import { cva } from "class-variance-authority";

export const badgeVariants = cva(
	"inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-md border border-transparent px-2 text-xs font-medium whitespace-nowrap transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&>svg]:pointer-events-none [&>svg]:size-3",
	{
		variants: {
			variant: {
				default: "bg-primary text-primary-foreground [a&]:hover:bg-primary/90",
				secondary: "bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90",
				destructive: "bg-destructive/12 text-destructive [a&]:hover:bg-destructive/20",
				outline:
					"border-border text-foreground [a&]:hover:bg-accent [a&]:hover:text-accent-foreground",
				ghost: "[a&]:hover:bg-accent [a&]:hover:text-accent-foreground",
				link: "text-primary underline-offset-4 [a&]:hover:underline",
				online: "bg-success/12 text-success",
				degraded: "bg-warning/12 text-warning",
				offline: "bg-destructive/12 text-destructive",
				syncing: "bg-info/12 text-info",
			},
		},
		defaultVariants: {
			variant: "default",
		},
	},
);
