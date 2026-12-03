import { useId } from "react";
import { Box } from "lucide-react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { containerName } from "@/lib/container-view";
import type { ServerContainer } from "@/types/pocketbase";

export function ContainerField({
	containers,
	value,
	hint,
	onChange,
}: {
	containers: ServerContainer[];
	value: string;
	hint: string;
	onChange: (id: string) => void;
}) {
	const labelID = useId();

	return (
		<div className="flex flex-col gap-1.5">
			<span id={labelID} className="text-[13px] font-medium text-muted-foreground">
				Container <span className="text-destructive">*</span>
			</span>
			<Select value={value} onValueChange={onChange} disabled={containers.length === 0}>
				<SelectTrigger aria-labelledby={labelID} className="h-9 w-full bg-background text-[13px]">
					<span className="flex min-w-0 items-center gap-2">
						<Box className="size-3.5 shrink-0 text-subtle" aria-hidden />
						<SelectValue
							placeholder={containers.length === 0 ? "No containers" : "Select a container"}
						/>
					</span>
				</SelectTrigger>
				<SelectContent>
					{containers.map((container) => (
						<SelectItem key={container.id} value={container.id}>
							{containerName(container)}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<span className="text-xs leading-[17px] wrap-anywhere text-subtle">{hint}</span>
		</div>
	);
}

export function DialogError({ message }: { message: string | undefined }) {
	if (!message) return null;
	return (
		<p role="alert" className="text-[13px] leading-5 wrap-anywhere text-destructive">
			{message}
		</p>
	);
}
