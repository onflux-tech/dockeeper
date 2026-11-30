import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useBackupPolicies } from "@/hooks/use-backups";
import { useCascadePreview } from "@/hooks/use-cascade-preview";
import type { ServerCascadePreview } from "@/hooks/use-cascade-preview";
import { useHasCapability } from "@/hooks/use-permissions";
import { CascadeDeleteDialog } from "../cascade-delete-dialog";

vi.mock("@/hooks/use-cascade-preview", () => ({
	useCascadePreview: vi.fn(),
}));
vi.mock("@/hooks/use-backups", () => ({
	useBackupPolicies: vi.fn(),
}));
vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: vi.fn(() => true),
}));

function rc(deletable: number) {
	return { deletable, protected: 0 };
}

const PREVIEW: ServerCascadePreview = {
	entity: { id: "srv1", name: "TakeFlow PROD", type: "server" },
	impact: {
		containers: rc(128),
		volumes: rc(38),
		images: rc(86),
		networks: rc(9),
		compose_stacks: rc(6),
		host_apps: rc(9),
		host_processes: rc(50),
		connectivity_samples: rc(0),
		proxy_instances: rc(2),
		proxy_routes: rc(20),
		health_checks: rc(6),
		alert_rules: rc(3),
		backup_policies: rc(3),
		backup_records: rc(58),
		notification_logs: rc(0),
		terminal_sessions: rc(0),
		traefik_routes: rc(3),
		metrics_records: rc(1_900_000),
	},
};

function renderDialog(onConfirm = vi.fn()) {
	render(
		<CascadeDeleteDialog
			open
			onOpenChange={() => {}}
			entityType="server"
			entityId="srv1"
			entityName="TakeFlow PROD"
			onConfirm={onConfirm}
		/>,
	);
	return onConfirm;
}

describe("CascadeDeleteDialog (server)", () => {
	beforeEach(() => {
		vi.mocked(useCascadePreview).mockReturnValue({
			data: PREVIEW,
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		} as never);
		vi.mocked(useBackupPolicies).mockReturnValue({
			data: [{ s3_bucket: "dockeeper-backups", s3_prefix: "takeflow-prod" }],
		} as never);
		vi.mocked(useHasCapability).mockReturnValue(true);
	});

	it("renders the curated impact grid and the kept line", () => {
		renderDialog();

		expect(screen.getByText("Delete TakeFlow PROD?")).toBeInTheDocument();
		expect(screen.getByText("128")).toBeInTheDocument();
		expect(screen.getByText("38")).toBeInTheDocument();
		expect(screen.getByText("86")).toBeInTheDocument();
		expect(screen.getByText("proxy routes").parentElement).toHaveTextContent("23");
		expect(screen.getByText("1.9M")).toBeInTheDocument();
		expect(
			screen.getByText("Backup archives stay in s3://dockeeper-backups/takeflow-prod"),
		).toBeInTheDocument();
	});

	it("requires the exact name and confirms", async () => {
		const user = userEvent.setup();
		const onConfirm = renderDialog();
		const del = screen.getByRole("button", { name: "Delete server" });

		expect(del).toBeDisabled();
		await user.type(screen.getByLabelText(/to confirm/), "TakeFlow");
		expect(del).toBeDisabled();
		await user.type(screen.getByLabelText(/to confirm/), " PROD");
		expect(del).toBeEnabled();

		await user.click(del);
		expect(onConfirm).toHaveBeenCalled();
	});

	it("explains the agent rejection and switches the uninstall tabs", async () => {
		const user = userEvent.setup();
		renderDialog();

		expect(
			screen.getByText("If the agent was installed, it keeps running on the host"),
		).toBeInTheDocument();
		expect(
			screen.getByText(/rejected if it tries to enroll again with the global token/),
		).toBeInTheDocument();
		expect(screen.getByText(/systemctl disable --now dockeeper-agent/)).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Docker" }));
		expect(screen.getByText("docker rm -f dockeeper-agent")).toBeInTheDocument();
		expect(screen.getByText("docker volume rm dockeeper-agent-data")).toBeInTheDocument();
	});

	it("blocks deletion when the impact fails to load", async () => {
		const refetch = vi.fn();
		vi.mocked(useCascadePreview).mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			refetch,
		} as never);
		const user = userEvent.setup();
		renderDialog();

		expect(screen.getByText("Couldn't load the impact")).toBeInTheDocument();
		await user.type(screen.getByLabelText(/to confirm/), "TakeFlow PROD");
		expect(screen.getByRole("button", { name: "Delete server" })).toBeDisabled();

		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(refetch).toHaveBeenCalled();
	});

	it("uses the plural bucket copy when the policies differ", () => {
		vi.mocked(useBackupPolicies).mockReturnValue({
			data: [
				{ s3_bucket: "bucket-a", s3_prefix: "prod" },
				{ s3_bucket: "bucket-b", s3_prefix: "prod" },
			],
		} as never);
		renderDialog();

		expect(screen.getByText("Backup archives stay in their S3 buckets")).toBeInTheDocument();
	});

	it("uses the singular copy without a policy or without backups.view", () => {
		vi.mocked(useBackupPolicies).mockReturnValue({ data: [] } as never);
		const { unmount } = render(
			<CascadeDeleteDialog
				open
				onOpenChange={() => {}}
				entityType="server"
				entityId="srv1"
				entityName="TakeFlow PROD"
				onConfirm={() => {}}
			/>,
		);
		expect(screen.getByText("Backup archives stay in their S3 bucket")).toBeInTheDocument();
		unmount();

		vi.mocked(useHasCapability).mockImplementation((capability) => capability !== "backups.view");
		renderDialog();
		expect(screen.getByText("Backup archives stay in their S3 bucket")).toBeInTheDocument();
	});

	it("sends the notification key the container cascade reads", async () => {
		const user = userEvent.setup();
		vi.mocked(useCascadePreview).mockReturnValue({
			data: {
				entity: { id: "c1", name: "web", type: "container" },
				impact: {
					alert_rules: rc(1),
					volumes: { ...rc(0), items: [] },
					notification_logs: rc(2),
					backup_policies: rc(0),
					terminal_sessions: rc(0),
					metrics_records: rc(0),
				},
			},
			isLoading: false,
			isError: false,
			refetch: vi.fn(),
		} as never);
		const onConfirm = vi.fn();

		render(
			<CascadeDeleteDialog
				open
				onOpenChange={() => {}}
				entityType="container"
				entityId="c1"
				entityName="web"
				onConfirm={onConfirm}
			/>,
		);

		expect(screen.getByText("Remove container")).toBeInTheDocument();
		await user.click(screen.getByRole("checkbox", { name: /Delete notification logs/ }));
		await user.click(screen.getByRole("button", { name: "Remove" }));

		expect(onConfirm).toHaveBeenCalledWith(
			expect.objectContaining({ remove_notification_logs: true }),
		);
		expect(onConfirm.mock.calls[0][0]).not.toHaveProperty("remove_notifications");
	});
});
