import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerRecord } from "@/types/pocketbase";
import { ServerNewMenu } from "../server-new-menu";

const mocks = vi.hoisted(() => ({
	capabilities: [] as string[],
	isSuperuser: false,
	navigate: vi.fn(),
	volumeDialog: vi.fn(),
	networkDialog: vi.fn(),
	pullDialog: vi.fn(),
	policyDialog: vi.fn(),
	healthDialog: vi.fn(),
	ruleDialog: vi.fn(),
}));

vi.mock("react-router", async () => {
	const actual = await vi.importActual<typeof import("react-router")>("react-router");
	return { ...actual, useNavigate: () => mocks.navigate };
});

vi.mock("@/hooks/use-permissions", () => ({
	useCapabilities: () => mocks.capabilities,
	useIsSuperuser: () => mocks.isSuperuser,
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({ data: { items: [], totalItems: 0 } }),
}));

vi.mock("@/hooks/use-notifications", () => ({
	useNotificationChannels: () => ({ data: [] }),
}));

vi.mock("@/components/volumes/create-volume-dialog", () => ({
	CreateVolumeDialog: (props: Record<string, unknown>) => {
		mocks.volumeDialog(props);
		return props.open ? <div data-testid="volume-dialog" /> : null;
	},
}));

vi.mock("@/components/networks/create-network-dialog", () => ({
	CreateNetworkDialog: (props: Record<string, unknown>) => {
		mocks.networkDialog(props);
		return props.open ? <div data-testid="network-dialog" /> : null;
	},
}));

vi.mock("@/components/images/pull-dialog", () => ({
	PullDialog: (props: Record<string, unknown>) => {
		mocks.pullDialog(props);
		return props.open ? <div data-testid="pull-dialog" /> : null;
	},
}));

vi.mock("@/components/backups/policy-dialog", () => ({
	PolicyDialog: (props: Record<string, unknown>) => {
		mocks.policyDialog(props);
		return props.open ? <div data-testid="policy-dialog" /> : null;
	},
}));

vi.mock("@/components/alerts/rule-dialog", () => ({
	RuleDialog: (props: Record<string, unknown>) => {
		mocks.ruleDialog(props);
		return props.open ? <div data-testid="rule-dialog" /> : null;
	},
}));

vi.mock("@/components/health-checks/health-check-dialog", () => ({
	HealthCheckDialog: (props: Record<string, unknown>) => {
		mocks.healthDialog(props);
		return props.open ? <div data-testid="health-dialog" /> : null;
	},
}));

const serverFixture = {
	id: "srv1",
	name: "TakeFlow PROD",
	os: "linux",
	arch: "amd64",
} as ServerRecord;

async function openMenu() {
	const user = userEvent.setup();
	render(
		<MemoryRouter>
			<ServerNewMenu server={serverFixture} />
		</MemoryRouter>,
	);
	await user.click(screen.getByRole("button", { name: /New/ }));
	return user;
}

describe("ServerNewMenu", () => {
	beforeEach(() => {
		mocks.capabilities = [
			"containers.manage",
			"compose.manage",
			"volumes.manage",
			"networks.manage",
			"images.manage",
			"backups.manage",
			"health.manage",
		];
		mocks.isSuperuser = false;
		mocks.navigate.mockClear();
		mocks.volumeDialog.mockClear();
		mocks.networkDialog.mockClear();
		mocks.pullDialog.mockClear();
		mocks.policyDialog.mockClear();
		mocks.healthDialog.mockClear();
		mocks.ruleDialog.mockClear();
	});

	it("does not mount dialogs before they are opened", () => {
		render(
			<MemoryRouter>
				<ServerNewMenu server={serverFixture} />
			</MemoryRouter>,
		);

		expect(mocks.healthDialog).not.toHaveBeenCalled();
		expect(mocks.ruleDialog).not.toHaveBeenCalled();
	});

	it("shows the three groups and the eight items", async () => {
		const user = userEvent.setup();
		render(
			<MemoryRouter>
				<ServerNewMenu server={serverFixture} />
			</MemoryRouter>,
		);

		const trigger = screen.getByRole("button", { name: /New/ });
		expect(trigger).toHaveAttribute("data-variant", "default");
		await user.click(trigger);

		expect(screen.getByText("WORKLOADS")).toBeInTheDocument();
		expect(screen.getByText("RESOURCES")).toBeInTheDocument();
		expect(screen.getByText("PROTECTION")).toBeInTheDocument();

		expect(screen.getByText("Container")).toBeInTheDocument();
		expect(screen.getByText("Run an image with ports, volumes and env")).toBeInTheDocument();
		expect(screen.getByText("Compose stack")).toBeInTheDocument();
		expect(screen.getByText("Paste a file or import one from this host")).toBeInTheDocument();
		expect(screen.getByText("Volume")).toBeInTheDocument();
		expect(screen.getByText("Named volume on TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("Network")).toBeInTheDocument();
		expect(screen.getByText("Bridge or overlay, with subnet")).toBeInTheDocument();
		expect(screen.getByText("Pull image")).toBeInTheDocument();
		expect(screen.getByText("Docker Hub or a registry saved in Settings")).toBeInTheDocument();
		expect(screen.getByText("Backup policy")).toBeInTheDocument();
		expect(screen.getByText("Volume or host app to S3")).toBeInTheDocument();
		expect(screen.getByText("Health check")).toBeInTheDocument();
		expect(screen.getByText("HTTP, TCP or process")).toBeInTheDocument();
		expect(screen.getByText("Alert rule")).toBeInTheDocument();
		expect(screen.getByText("Metric or event on this server")).toBeInTheDocument();
	});

	it("disables the item without the capability and shows the capability", async () => {
		await openMenu();

		const item = screen.getByText("Alert rule").closest("[role='menuitem']");
		expect(item).toHaveAttribute("data-disabled");
		expect(screen.getByText("alerts.manage")).toBeInTheDocument();
	});

	it("opens the volume dialog with the server of the context", async () => {
		const user = await openMenu();

		await user.click(screen.getByText("Volume"));

		expect(screen.getByTestId("volume-dialog")).toBeInTheDocument();
		expect(mocks.volumeDialog.mock.calls.at(-1)?.[0]).toMatchObject({
			open: true,
			serverID: "srv1",
		});
	});

	it("opens the backup policy and the alert rule with the data of the server", async () => {
		mocks.capabilities = [...mocks.capabilities, "alerts.manage"];
		const user = await openMenu();

		await user.click(screen.getByText("Backup policy"));
		expect(screen.getByTestId("policy-dialog")).toBeInTheDocument();
		expect(mocks.policyDialog.mock.calls.at(-1)?.[0]).toMatchObject({
			open: true,
			serverID: "srv1",
		});

		await user.click(screen.getByRole("button", { name: /New/ }));
		await user.click(screen.getByText("Alert rule"));
		expect(screen.getByTestId("rule-dialog")).toBeInTheDocument();
		expect(mocks.ruleDialog.mock.calls.at(-1)?.[0]).toMatchObject({
			open: true,
			servers: [serverFixture],
			defaultServerId: "srv1",
		});
	});

	it("links Container and Compose stack to create pages scoped to the server", async () => {
		const user = await openMenu();

		await user.click(screen.getByText("Container"));
		expect(mocks.navigate).toHaveBeenCalledWith("/containers/create?server=srv1");

		await user.click(screen.getByRole("button", { name: /New/ }));
		await user.click(screen.getByText("Compose stack"));
		expect(mocks.navigate).toHaveBeenCalledWith("/compose/create?server=srv1");
	});

	it("opens Network, Pull image, and Health check dialogs with the server context", async () => {
		const user = await openMenu();

		await user.click(screen.getByText("Network"));
		expect(screen.getByTestId("network-dialog")).toBeInTheDocument();
		expect(mocks.networkDialog.mock.calls.at(-1)?.[0]).toMatchObject({
			open: true,
			serverID: "srv1",
		});

		await user.click(screen.getByRole("button", { name: /New/ }));
		await user.click(screen.getByText("Pull image"));
		expect(screen.getByTestId("pull-dialog")).toBeInTheDocument();
		expect(mocks.pullDialog.mock.calls.at(-1)?.[0]).toMatchObject({
			open: true,
			serverID: "srv1",
		});

		await user.click(screen.getByRole("button", { name: /New/ }));
		await user.click(screen.getByText("Health check"));
		expect(screen.getByTestId("health-dialog")).toBeInTheDocument();
		expect(mocks.healthDialog.mock.calls.at(-1)?.[0]).toMatchObject({
			open: true,
			serverID: "srv1",
		});
	});
});
