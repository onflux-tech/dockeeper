import {
	ArrowUpRight,
	Box,
	Cpu,
	History,
	Plus,
	Server,
	Terminal,
	TriangleAlert,
} from "lucide-react";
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
		icon: TriangleAlert,
	},
	{
		title: "Servers",
		description: "CPU, memory and disk for every server, live.",
		icon: Server,
	},
	{
		title: "Activity",
		description: "Who did what, from deploys to restarts.",
		icon: History,
	},
];

const facts = [
	{ icon: ArrowUpRight, label: "Outbound only, agent to manager" },
	{ icon: Cpu, label: "Linux on amd64 or arm64" },
	{ icon: Box, label: "Docker optional: host-only mode without it" },
];

export function FirstRun({ checklist, canManageServers }: FirstRunProps) {
	return (
		<div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
			<div className="flex flex-col gap-7">
				<section className="rounded-xl border bg-card p-8">
					<div className="flex flex-col gap-6">
						<div className="flex items-start gap-4">
							<span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
								<Server className="size-6" aria-hidden />
							</span>
							<div className="flex flex-col gap-2">
								<h2 className="text-[22px] font-semibold tracking-[-0.3px]">
									Connect your first server
								</h2>
								<p className="max-w-[560px] text-sm leading-[21px] text-muted-foreground">
									Dockeeper watches each server through a small agent. The agent dials out to this
									manager on port 50051, so you don&apos;t open anything on the server.
								</p>
							</div>
						</div>

						<div className="grid gap-4 md:grid-cols-3">
							{steps.map((step, index) => (
								<div
									key={step.title}
									className="flex flex-col gap-2.5 rounded-lg border bg-background p-4"
								>
									<span className="flex size-6 items-center justify-center rounded-full bg-secondary font-mono text-[12px] font-semibold text-muted-foreground">
										{index + 1}
									</span>
									<p className="text-[14px] font-semibold">{step.title}</p>
									<p className="text-[13px] leading-[19px] text-muted-foreground">
										{step.description}
									</p>
								</div>
							))}
						</div>

						<div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
							{facts.map((fact) => {
								const Icon = fact.icon;
								return (
									<span key={fact.label} className="flex items-center gap-1.5">
										<Icon className="size-3.5 text-subtle" aria-hidden />
										<span className="text-[12px] text-muted-foreground">{fact.label}</span>
									</span>
								);
							})}
						</div>

						{canManageServers ? (
							<div className="flex flex-wrap items-center gap-2">
								<Button asChild>
									<Link to="/servers/create">
										<Plus aria-hidden />
										Add server
									</Link>
								</Button>
								<Button variant="ghost" asChild>
									<Link to="/servers/create?mode=quick">
										<Terminal aria-hidden />
										Quick install
									</Link>
								</Button>
							</div>
						) : null}
					</div>
				</section>

				<section className="flex flex-col gap-3">
					<p className="text-[11px] font-semibold tracking-[0.08em] text-subtle">
						WHAT SHOWS UP HERE
					</p>
					<div className="grid gap-4 md:grid-cols-3">
						{previews.map((preview) => {
							const Icon = preview.icon;
							return (
								<div key={preview.title} className="rounded-[10px] border bg-card p-4">
									<div className="flex items-center gap-2">
										<Icon className="size-[15px] text-subtle" aria-hidden />
										<p className="text-[13px] font-semibold text-muted-foreground">
											{preview.title}
										</p>
									</div>
									<p className="mt-2 text-[12px] leading-[17px] text-subtle">
										{preview.description}
									</p>
								</div>
							);
						})}
					</div>
				</section>
			</div>

			<div>{checklist}</div>
		</div>
	);
}
