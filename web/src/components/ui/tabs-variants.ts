import { cva } from "class-variance-authority";

export const tabsListVariants = cva(
	"group/tabs-list inline-flex w-fit items-center justify-start gap-1 border-b border-border text-muted-foreground group-data-[orientation=horizontal]/tabs:h-10 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col group-data-[orientation=vertical]/tabs:border-b-0 group-data-[orientation=vertical]/tabs:border-l data-[variant=line]:border-b-0",
	{
		variants: {
			variant: {
				default: "",
				line: "bg-transparent",
			},
		},
		defaultVariants: {
			variant: "default",
		},
	},
);

export const tabsTriggerVariants = cva(
	"relative inline-flex h-full shrink-0 items-center justify-center gap-1.5 border-b-2 border-transparent px-2.5 text-[13px] font-medium whitespace-nowrap transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:border-primary data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:[&_svg]:text-primary group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start group-data-[orientation=vertical]/tabs:border-b-0 group-data-[orientation=vertical]/tabs:border-l-2 group-data-[orientation=vertical]/tabs:px-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
);
