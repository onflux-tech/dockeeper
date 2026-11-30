import { CircleAlert } from "lucide-react";
import * as React from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type FieldProps = React.ComponentProps<typeof Input> & {
	label: string;
	error?: string;
};

function Field({ label, error, id, className, ...props }: FieldProps) {
	const generated = React.useId();
	const inputId = id ?? generated;
	const errorId = `${inputId}-error`;
	return (
		<div className={cn("flex w-full flex-col gap-1.5", className)}>
			<label htmlFor={inputId} className="text-[13px] font-medium text-muted-foreground">
				{label}
			</label>
			<Input
				id={inputId}
				aria-invalid={error ? true : undefined}
				aria-describedby={error ? errorId : undefined}
				{...props}
			/>
			{error ? (
				<p id={errorId} className="flex items-center gap-1.5 text-xs text-destructive">
					<CircleAlert className="size-3.5 shrink-0" aria-hidden />
					{error}
				</p>
			) : null}
		</div>
	);
}

export { Field };
