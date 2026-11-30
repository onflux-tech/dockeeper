import { useState } from "react";
import { CheckCheck, CircleDashed, X } from "lucide-react";
import { Link } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { useCapabilities, useIsSuperuser } from "@/hooks/use-permissions";
import { setupProgress, setupSummary, type SetupStep } from "@/lib/overview";

const DISMISS_KEY = "dk-overview-setup-dismissed";

interface SetupChecklistProps {
	steps: SetupStep[];
	firstRun: boolean;
	pending: boolean;
}

export function SetupChecklist({ steps, firstRun, pending }: SetupChecklistProps) {
	const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === "1");
	const capabilities = useCapabilities();
	const isSuperuser = useIsSuperuser();

	if (pending) {
		return (
			<div className="rounded-xl border bg-card p-5">
				<div className="flex flex-col gap-3">
					<Skeleton className="h-4 w-2/3" />
					<Skeleton className="h-1.5 w-full" />
					<Skeleton className="h-14 w-full" />
				</div>
			</div>
		);
	}

	if (dismissed) return null;

	const done = setupProgress(steps);
	if (steps.length > 0 && done === steps.length) return null;

	const has = (capability: string) => {
		if (isSuperuser) return true;
		if (capabilities.includes(capability)) return true;
		if (capability.endsWith(".view")) {
			return capabilities.includes(capability.replace(/\.view$/, ".manage"));
		}
		return false;
	};

	const allowed = (step: SetupStep) => step.capabilities.every(has);
	const next = steps.find((step) => step.status === "pending");
	const others = steps.filter((step) => step.id !== next?.id && step.status !== "done");

	const nextRow = next ? (
		<>
			<CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
			<div>
				<p className="text-[13px] font-medium">{next.title}</p>
				<p className="text-xs text-muted-foreground">{next.description}</p>
			</div>
		</>
	) : null;

	return (
		<section className="rounded-xl border bg-card p-5">
			<div className="flex items-center gap-2">
				<h2 className="flex-1 text-[15px] font-semibold">
					{firstRun ? "Set up Dockeeper" : "Finish setting up your fleet"}
				</h2>
				<button
					type="button"
					aria-label="Dismiss setup"
					className="text-subtle transition-colors hover:text-foreground"
					onClick={() => {
						localStorage.setItem(DISMISS_KEY, "1");
						setDismissed(true);
					}}
				>
					<X className="size-4" aria-hidden />
				</button>
			</div>

			<div className="mt-4 flex items-center gap-3">
				<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
					<div
						className="h-1.5 rounded-full bg-primary"
						style={{ width: `${(done / steps.length) * 100}%` }}
					/>
				</div>
				<span className="shrink-0 font-mono text-[12px] text-muted-foreground">
					{done} of {steps.length}
				</span>
			</div>

			{done > 0 ? (
				<div className="mt-3 flex items-center gap-2 text-[13px] text-muted-foreground">
					<CheckCheck className="size-4 shrink-0 text-primary" aria-hidden />
					{setupSummary(steps)}
				</div>
			) : null}

			{next && nextRow ? (
				allowed(next) ? (
					<Link
						to={next.href}
						className="mt-3 flex items-start gap-3 rounded-lg border bg-secondary/50 p-3 hover:border-primary/40"
					>
						{nextRow}
					</Link>
				) : (
					<div className="mt-3 flex items-start gap-3 rounded-lg border bg-secondary/50 p-3">
						{nextRow}
					</div>
				)
			) : null}

			{others.length > 0 ? (
				<ul className="mt-3 flex flex-col divide-y divide-border">
					{others.map((step) => (
						<li key={step.id} className="flex flex-col gap-0.5 py-2">
							<p className="text-[13px]">{step.title}</p>
							<p className="text-[11px] text-subtle">
								{step.status === "unknown" ? "Couldn't check" : step.description}
							</p>
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}
