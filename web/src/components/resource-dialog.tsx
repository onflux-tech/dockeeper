import type { ReactNode } from "react";
import { CircleCheck, CircleX, Server, X, type LucideIcon } from "lucide-react";
import { useReturnFocus } from "@/hooks/use-return-focus";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export type DialogTone = "neutral" | "destructive" | "warning" | "success";

const TILE: Record<DialogTone, string> = {
	neutral: "border border-border bg-secondary text-foreground",
	destructive: "bg-destructive/12 text-destructive",
	warning: "bg-warning/12 text-warning",
	success: "bg-accent-soft text-primary",
};

export function ResourceDialogContent({
	className,
	children,
	...props
}: React.ComponentProps<typeof DialogContent>) {
	const { probe, onCloseAutoFocus } = useReturnFocus();

	return (
		<DialogContent
			showCloseButton={false}
			onCloseAutoFocus={onCloseAutoFocus}
			onOpenAutoFocus={(event) => {
				const field = (event.currentTarget as HTMLElement).querySelector<HTMLElement>(
					"[data-autofocus]",
				);
				if (!field) return;
				event.preventDefault();
				field.focus();
			}}
			className={cn(
				"max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] gap-4 overflow-x-hidden overflow-y-auto p-[21px] leading-[normal] shadow-[0_16px_48px_#00000099] sm:max-w-[492px]",
				className,
			)}
			{...props}
		>
			{probe}
			{children}
		</DialogContent>
	);
}

export function ResourceDialogHeader({
	icon: Icon,
	iconClassName,
	tone = "neutral",
	title,
	description,
	onServer = false,
	onClose,
}: {
	icon: LucideIcon;
	iconClassName?: string;
	tone?: DialogTone;
	title: string;
	description: ReactNode;
	onServer?: boolean;
	onClose: () => void;
}) {
	return (
		<div className="flex items-center gap-3">
			<span
				className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", TILE[tone])}
			>
				<Icon className={cn("size-4", iconClassName)} aria-hidden />
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<DialogTitle
					title={title}
					className={cn(
						"line-clamp-3 leading-[normal] font-semibold wrap-anywhere",
						onServer ? "text-lg" : "text-[17px]",
					)}
				>
					{title}
				</DialogTitle>
				<DialogDescription
					className={cn(
						"flex items-center gap-1.5 leading-[normal] text-subtle",
						onServer ? "text-[13px]" : "text-xs",
					)}
				>
					{onServer ? <Server className="size-3 shrink-0" aria-hidden /> : null}
					<span className="min-w-0 wrap-anywhere">{description}</span>
				</DialogDescription>
			</div>
			<Button
				variant="ghost"
				className="size-7 shrink-0 rounded-md p-0 text-subtle"
				aria-label="Close"
				onClick={onClose}
			>
				<X className="size-4" />
			</Button>
		</div>
	);
}

export function DialogCheck({ ok, children }: { ok: boolean; children: ReactNode }) {
	const Icon = ok ? CircleCheck : CircleX;
	return (
		<p className="flex gap-1.5 text-xs leading-[17px] text-subtle">
			<Icon
				className={cn("mt-0.5 size-3 shrink-0", ok ? "text-primary" : "text-destructive")}
				aria-hidden
			/>
			<span className="min-w-0 wrap-anywhere">{children}</span>
		</p>
	);
}
