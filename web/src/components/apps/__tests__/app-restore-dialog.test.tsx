import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AppRestoreDialog } from "../app-restore-dialog";
import type { BackupPolicyRecord, BackupRecordRecord, HostAppRecord } from "@/types/pocketbase";

const mockMutate = vi.fn();

vi.mock("@/hooks/use-backups", () => ({
	useRestoreBackup: () => ({
		mutate: mockMutate,
		isPending: false,
	}),
}));

const app: HostAppRecord = {
	id: "app1",
	collectionId: "host_apps",
	collectionName: "host_apps",
	created: "",
	updated: "",
	server: "srv1",
	source: "pm2",
	name: "webhook-relay",
	unit: "",
	pm_id: "0",
	status: "running",
	pids: [48211],
	ports: [8787],
	cpu_percent: 0.3,
	mem_bytes: 96 * 1024 * 1024,
	disk_read_bytes: 0,
	disk_write_bytes: 0,
	restarts: 14,
	uptime_seconds: 8040,
	user: "deploy",
	cwd: "/srv/webhook-relay",
	exec_path: "node dist/server.js",
	log_path: "/home/deploy/.pm2/logs/webhook-relay-out.log",
	last_seen: "2026-12-01T12:00:00Z",
};

const policy: BackupPolicyRecord = {
	id: "pol1",
	collectionId: "backup_policies",
	collectionName: "backup_policies",
	created: "",
	updated: "",
	volume: "",
	server: "srv1",
	target_type: "host_app",
	app_source: "pm2",
	app_name: "webhook-relay",
	paths: ["/srv/webhook-relay/data"],
	exclude: ["*.log"],
	max_bytes: 0,
	schedule: "0 4 * * *",
	retention_days: 14,
	s3_bucket: "dockeeper-backups",
	s3_prefix: "webhook-relay/",
	enabled: true,
};

const records: BackupRecordRecord[] = [
	{
		id: "rec-ok",
		collectionId: "backup_records",
		collectionName: "backup_records",
		created: "",
		updated: "",
		policy: "pol1",
		volume_name: "",
		server: "srv1",
		target_type: "host_app",
		app_source: "pm2",
		app_name: "webhook-relay",
		target_label: "webhook-relay",
		manifest: null,
		s3_key: "webhook-relay/ok.tar.gz",
		size: 12 * 1024 * 1024,
		status: "success",
		started_at: "2026-12-01T04:01:00Z",
		completed_at: "2026-12-01T04:01:09Z",
		error: "",
	},
	{
		id: "rec-fail",
		collectionId: "backup_records",
		collectionName: "backup_records",
		created: "",
		updated: "",
		policy: "pol1",
		volume_name: "",
		server: "srv1",
		target_type: "host_app",
		app_source: "pm2",
		app_name: "webhook-relay",
		target_label: "webhook-relay",
		manifest: null,
		s3_key: "",
		size: 0,
		status: "failed",
		started_at: "2026-11-30T04:00:00Z",
		completed_at: "2026-11-30T04:00:02Z",
		error: "Permission denied",
	},
];

describe("AppRestoreDialog", () => {
	beforeEach(() => {
		mockMutate.mockReset();
	});

	it("requires exact app name confirmation before enabling Restore", () => {
		render(
			<AppRestoreDialog
				open
				onOpenChange={vi.fn()}
				app={app}
				serverName="TakeFlow PROD"
				serverOnline
				canManageBackups
				policy={policy}
				records={records}
			/>,
		);

		const submit = screen.getByRole("button", { name: /Restore webhook-relay/i });
		expect(submit).toBeDisabled();

		fireEvent.change(screen.getByPlaceholderText("webhook-relay"), {
			target: { value: "webhook" },
		});
		expect(submit).toBeDisabled();

		fireEvent.change(screen.getByPlaceholderText("webhook-relay"), {
			target: { value: "webhook-relay" },
		});
		expect(submit).toBeEnabled();

		fireEvent.click(submit);
		expect(mockMutate).toHaveBeenCalledWith("rec-ok", expect.any(Object));
	});

	it("disables restore when server is offline or user lacks backups.manage", () => {
		const { rerender } = render(
			<AppRestoreDialog
				open
				onOpenChange={vi.fn()}
				app={app}
				serverName="TakeFlow PROD"
				serverOnline={false}
				canManageBackups
				policy={policy}
				records={records}
			/>,
		);

		fireEvent.change(screen.getByPlaceholderText("webhook-relay"), {
			target: { value: "webhook-relay" },
		});
		expect(screen.getByRole("button", { name: /Restore webhook-relay/i })).toBeDisabled();
		expect(screen.getByText(/server offline/i)).toBeInTheDocument();

		rerender(
			<AppRestoreDialog
				open
				onOpenChange={vi.fn()}
				app={app}
				serverName="TakeFlow PROD"
				serverOnline
				canManageBackups={false}
				policy={policy}
				records={records}
			/>,
		);
		expect(screen.getByRole("button", { name: /Restore webhook-relay/i })).toBeDisabled();
		expect(screen.getByText(/missing backups\.manage/i)).toBeInTheDocument();
	});
});
