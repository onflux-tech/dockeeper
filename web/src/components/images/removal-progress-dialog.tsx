import {
	Ban,
	CircleCheck,
	CircleDashed,
	CircleX,
	LoaderCircle,
	RotateCw,
	Trash2,
	TriangleAlert,
} from "lucide-react";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCleanupStore, type CleanupRun, type StepState } from "@/stores/cleanup-store";

const STATUS: Record<StepState, { icon: typeof Ban; tone: string; label: string; text: string }> = {
	done: { icon: CircleCheck, tone: "text-primary", label: "removed", text: "text-primary" },
	running: {
		icon: LoaderCircle,
		tone: "animate-spin text-info",
		label: "removing…",
		text: "text-subtle",
	},
	pending: { icon: CircleDashed, tone: "text-subtle", label: "queued", text: "text-subtle" },
	failed: { icon: CircleX, tone: "text-destructive", label: "failed", text: "text-destructive" },
	cancelled: { icon: Ban, tone: "text-subtle", label: "cancelled", text: "text-subtle" },
};

export function RemovalProgressDialog({ run }: { run: CleanupRun }) {
	const close = useCleanupStore((state) => state.close);
	const forget = useCleanupStore((state) => state.forget);
	const retry = useCleanupStore((state) => state.retry);
	const cancelRemaining = useCleanupStore((state) => state.cancelRemaining);

	const total = run.steps.length;
	const count = (state: StepState) => run.steps.filter((step) => step.state === state).length;
	const removed = count("done");
	const failed = count("failed");
	const cancelled = count("cancelled");
	const planned = total - cancelled;
	const settled = removed + failed;
	const percent = planned === 0 ? 100 : Math.round((settled / planned) * 100);
	const clean = failed === 0 && cancelled === 0;
	const servers = [...new Set(run.steps.map((step) => step.server.name))].join(" · ");
	const title = !run.finished
		? `Remove ${plural(total, "image")}`
		: clean
			? `Removed ${plural(total, "image")}`
			: `Removed ${removed} of ${total}`;
	const summary = [
		`${removed} removed`,
		failed ? `${failed} failed` : "",
		cancelled ? `${cancelled} cancelled` : "",
	]
		.filter(Boolean)
		.join(", ");

	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : close())}>
			<ResourceDialogContent>
				<ResourceDialogHeader
					icon={!run.finished ? Trash2 : clean ? CircleCheck : TriangleAlert}
					tone={!run.finished ? "destructive" : clean ? "success" : "warning"}
					title={title}
					description={run.finished && failed ? `${failed} failed · ${servers}` : servers}
					onClose={close}
				/>

				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between gap-2 text-xs">
						<span className="text-muted-foreground">
							{run.finished ? summary : `Processing ${settled} of ${planned}`}
						</span>
						<span className="text-subtle">{percent}%</span>
					</div>
					<div
						role="progressbar"
						aria-label="Removal progress"
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={percent}
						className="h-1.5 overflow-hidden rounded-[3px] bg-secondary"
					>
						<span
							className="block h-full rounded-[3px] bg-primary"
							style={{ width: `${percent}%` }}
						/>
					</div>
				</div>

				<ul className="max-h-72 overflow-y-auto rounded-lg border border-border">
					{run.steps.map((step) => {
						if (step.kind !== "image") return null;
						const status = STATUS[step.state];
						return (
							<li
								key={step.image.id}
								className="flex items-start gap-2.5 border-t border-border px-3 py-[9px] first:border-t-0"
							>
								<span className="flex h-[18px] w-4 shrink-0 items-center overflow-hidden">
									<status.icon className={cn("size-[15px]", status.tone)} aria-hidden />
								</span>
								<span className="flex min-w-0 flex-1 flex-col gap-0.5">
									<span className="truncate text-[13px] font-medium" title={step.image.name}>
										{step.image.name}
									</span>
									<span className="truncate text-xs text-subtle">{step.server.name}</span>
									{step.error ? (
										<span className="font-mono text-xs wrap-anywhere text-destructive">
											{step.error}
										</span>
									) : null}
								</span>
								<span className={cn("shrink-0 text-xs", status.text)}>{status.label}</span>
							</li>
						);
					})}
				</ul>

				<div className="flex justify-end gap-2 pt-1">
					{!run.finished ? (
						<Button
							key="cancel"
							variant="ghost"
							className="has-[>svg]:px-3.5"
							disabled={count("pending") === 0}
							onClick={() => cancelRemaining(run.id)}
						>
							<Ban />
							Cancel remaining
						</Button>
					) : (
						<>
							{failed > 0 ? (
								<Button
									key="retry"
									variant="secondary"
									className="has-[>svg]:px-3.5"
									onClick={() => retry(run.id)}
								>
									<RotateCw />
									Retry failed
								</Button>
							) : null}
							<Button
								key="done"
								onClick={() => {
									close();
									forget(run.id);
								}}
							>
								Close
							</Button>
						</>
					)}
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
