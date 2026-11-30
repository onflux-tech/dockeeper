import { Activity, BellRing, Plus, Server } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

interface FirstRunProps {
	checklist: React.ReactNode;
	canManageServers: boolean;
}

const steps = [
	{
		title: "Name it",
		description: "Pick a name, or let Quick install use the hostname.",
	},
	{
		title: "Run one command",
		description: "Paste the install command on the server. It needs sudo.",
	},
	{
		title: "Watch it connect",
		description: "It shows up here as soon as the agent checks in.",
	},
];

const previews = [
	{
		title: "Needs attention",
		description: "Failed backups, firing alerts and failing checks, newest first.",
		icon: BellRing,
	},
	{
		title: "Servers",
		description: "CPU, memory and disk for every server, live.",
		icon: Server,
	},
	{
		title: "Activity",
		description: "Who did what, from deploys to restarts.",
		icon: Activity,
	},
];

const facts = [
	"Outbound only, agent to manager",
	"Linux on amd64 or arm64",
	"Docker optional: host-only mode without it",
];

export function FirstRun({ checklist, canManageServers }: FirstRunProps) {
	return (
		<div className="flex flex-col gap-6">
			<section className="rounded-xl border bg-card p-8">
				<div className="flex items-start gap-4">
					<span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
						<Server className="size-6" aria-hidden />
					</span>
					<div>
						<h2 className="text-[22px] font-semibold tracking-[-0.3px]">
							Connect your first server
						</h2>
						<p className="mt-2 max-w-[560px] text-sm leading-[21px] text-muted-foreground">
							Dockeeper watches each server through a small agent. The agent dials out to this
							manager on port 50051, so you don&apos;t open anything on the server.
						</p>
					</div>
				</div>

				<div className="mt-6 grid gap-4 md:grid-cols-3">
					{steps.map((step, index) => (
						<div key={step.title} className="flex items-start gap-3">
							<span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary font-mono text-[11px] text-muted-foreground">
								{index + 1}
							</span>
							<div>
								<p className="text-[13px] font-medium">{step.title}</p>
								<p className="text-[13px] leading-[19px] text-muted-foreground">
									{step.description}
								</p>
							</div>
						</div>
					))}
				</div>

				<div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
					{facts.map((fact) => (
						<span key={fact}>{fact}</span>
					))}
				</div>

				{canManageServers ? (
					<div className="mt-6 flex flex-wrap items-center gap-2">
						<Button asChild>
							<Link to="/servers/create">
								<Plus aria-hidden />
								Add server
							</Link>
						</Button>
						<Button variant="secondary" asChild>
							<Link to="/servers">Quick install</Link>
						</Button>
					</div>
				) : null}
			</section>

			{checklist}

			<section>
				<p className="text-[11px] font-medium tracking-[0.08em] text-subtle">WHAT SHOWS UP HERE</p>
				<div className="mt-3 grid gap-3 md:grid-cols-3">
					{previews.map((preview) => {
						const Icon = preview.icon;
						return (
							<div key={preview.title} className="rounded-xl border bg-card p-4">
								<div className="flex items-center gap-2">
									<Icon className="size-4 text-muted-foreground" aria-hidden />
									<p className="text-[13px] font-medium">{preview.title}</p>
								</div>
								<p className="mt-1.5 text-xs leading-[17px] text-muted-foreground">
									{preview.description}
								</p>
							</div>
						);
					})}
				</div>
			</section>
		</div>
	);
}
