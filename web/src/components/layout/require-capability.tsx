import { useState } from "react";
import { Link, useLocation } from "react-router";
import { ArrowLeft, Copy, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useHasCapability } from "@/hooks/use-permissions";
import { capabilityPageName } from "@/lib/capability-pages";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";

interface RequireCapabilityProps {
	capability: string;
	children: React.ReactNode;
}

export function RequireCapability({ capability, children }: RequireCapabilityProps) {
	const hasAccess = useHasCapability(capability);

	if (!hasAccess) {
		return <AccessDenied capability={capability} />;
	}

	return <>{children}</>;
}

function accessRequest(email: string, opened: string, capability: string, groups: string[]) {
	const intro = `Hi, I signed in as ${email} and tried to open ${opened}. It needs the ${capability} capability`;
	if (groups.length === 0) {
		return `${intro}, and my account isn't in any group yet. Could you grant it?`;
	}
	return `${intro}, which my group (${groups.join(", ")}) doesn't include. Could you grant it?`;
}

function AccessDenied({ capability }: { capability: string }) {
	const admin = useAuthStore((s) => s.admin);
	const logout = useAuthStore((s) => s.logout);
	const location = useLocation();
	const [showManual, setShowManual] = useState(false);

	const email = admin?.email ?? "";
	const groups = admin?.groups ?? [];
	const opened = `${location.pathname}${location.search}`;
	const page = capabilityPageName(capability);
	const request = accessRequest(email, opened, capability, groups);

	const facts: { label: string; value: string; mono?: boolean }[] = [
		{ label: "Needs", value: capability, mono: true },
		{ label: "Your group", value: groups.length > 0 ? groups.join(", ") : "No group" },
		{ label: "Link you opened", value: opened, mono: true },
	];

	async function copyRequest() {
		try {
			await navigator.clipboard.writeText(request);
			setShowManual(false);
			toast.success("Access request copied");
		} catch {
			setShowManual(true);
			toast.error("Couldn't copy. Select the text and copy it manually.");
		}
	}

	return (
		<div className="flex min-h-full items-center justify-center">
			<div className="flex w-[560px] max-w-full flex-col gap-[20px] pb-[72px]">
				<span className="flex size-12 items-center justify-center rounded-xl border border-border bg-secondary">
					<Lock className="size-[22px] text-muted-foreground" aria-hidden />
				</span>

				<div className="flex flex-col gap-[8px]">
					<h1 className="text-[26px] font-semibold tracking-[-0.4px] text-foreground">
						You can&apos;t open {page}
					</h1>
					<p className="text-[15px]/[23px] text-muted-foreground">
						This page needs the {capability} capability, and your group doesn&apos;t include it.
					</p>
				</div>

				<dl className="flex flex-col overflow-hidden rounded-[10px] border border-border">
					{facts.map((fact, index) => (
						<div
							key={fact.label}
							className={cn(
								"flex min-h-[38px] items-center gap-[12px] px-[14px] py-2",
								index > 0 && "border-t border-border",
							)}
						>
							<dt className="w-[120px] shrink-0 text-xs text-muted-foreground">{fact.label}</dt>
							<dd
								className={cn(
									"min-w-0 flex-1 text-[13px] break-all text-foreground",
									fact.mono && "font-mono",
								)}
							>
								{fact.value}
							</dd>
						</div>
					))}
				</dl>

				<p className="text-[13px]/[20px] text-subtle">
					{groups.length > 0
						? `Ask an admin to add ${capability} to ${groups.join(", ")} in Settings › Groups, or to move you to a group that has it.`
						: `Ask an admin to add you to a group that has ${capability}.`}
				</p>

				<div className="flex flex-wrap items-center gap-[8px]">
					<Button className="px-3.5 has-[>svg]:px-3.5" onClick={() => void copyRequest()}>
						<Copy aria-hidden />
						Copy access request
					</Button>
					<Button variant="ghost" className="px-3.5 has-[>svg]:px-3.5" asChild>
						<Link to="/">
							<ArrowLeft aria-hidden />
							Go to Overview
						</Link>
					</Button>
				</div>

				{showManual && (
					<textarea
						readOnly
						rows={4}
						aria-label="Access request"
						value={request}
						onFocus={(event) => event.currentTarget.select()}
						className="w-full resize-none rounded-lg border border-border bg-background p-3 text-[13px]/[20px] text-foreground outline-none focus-visible:border-ring"
					/>
				)}

				<p className="flex items-center gap-[6px] pt-[4px] text-xs">
					<span className="text-subtle">Signed in as {email} ·</span>
					<button
						type="button"
						onClick={() => void logout()}
						className="rounded-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
					>
						Sign out
					</button>
				</p>
			</div>
		</div>
	);
}
