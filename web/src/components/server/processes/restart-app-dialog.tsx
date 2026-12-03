import { RotateCw } from "lucide-react";
import { ResourceDialogContent, ResourceDialogHeader } from "@/components/resource-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { appSourceLabel } from "@/lib/process-view";
import type { HostAppRecord } from "@/types/pocketbase";

export function RestartAppDialog({
	app,
	serverName,
	onClose,
	onConfirm,
}: {
	app: HostAppRecord;
	serverName: string;
	onClose: () => void;
	onConfirm: () => void;
}) {
	return (
		<Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
			<ResourceDialogContent className="sm:max-w-[420px]">
				<ResourceDialogHeader
					icon={RotateCw}
					title={`Restart ${app.name}?`}
					description={`${appSourceLabel(app.source)} · ${serverName}`}
					onClose={onClose}
				/>
				<p className="text-[13px] leading-5 wrap-anywhere text-muted-foreground">
					Dockeeper asks the agent to run restart on {app.name}.
				</p>
				<div className="flex min-w-0 justify-end gap-2 pt-1">
					<Button variant="ghost" onClick={onClose}>
						Cancel
					</Button>
					<Button className="min-w-0 has-[>svg]:px-3.5" onClick={onConfirm}>
						<RotateCw />
						<span className="truncate">Restart {app.name}</span>
					</Button>
				</div>
			</ResourceDialogContent>
		</Dialog>
	);
}
