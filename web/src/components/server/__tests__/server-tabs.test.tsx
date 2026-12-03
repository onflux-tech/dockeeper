import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServerTabs } from "../server-tabs";

const mocks = vi.hoisted(() => ({
	capabilities: [
		"host.apps.view",
		"containers.view",
		"proxies.view",
		"volumes.view",
		"backups.view",
	],
	isSuperuser: false,
	appCount: 9,
	containerCount: 128,
	processCount: 50,
	proxyCount: 23,
	backupRecords: [
		{ id: "b1", status: "failed" },
		{ id: "b2", status: "success" },
	],
}));

vi.mock("@/hooks/use-permissions", () => ({
	useCapabilities: () => mocks.capabilities,
	useIsSuperuser: () => mocks.isSuperuser,
}));

vi.mock("@/hooks/use-host-inventory", () => ({
	useHostAppSummary: () => ({
		data: { total: mocks.appCount, by_server: { srv1: mocks.appCount } },
	}),
}));

vi.mock("@/hooks/use-containers", () => ({
	useContainerSummary: () => ({
		data: {
			total: mocks.containerCount,
			running: mocks.containerCount,
			stopped: 0,
			by_server: { srv1: mocks.containerCount },
			server_by_container: {},
		},
	}),
}));

vi.mock("@/hooks/use-server-resources", () => ({
	useServerInventory: () => ({
		data: {
			apps: [],
			processes: Array.from({ length: mocks.processCount }, (_, pid) => ({ pid })),
		},
	}),
}));

vi.mock("@/hooks/use-proxies", () => ({
	useProxyRoutes: () => ({ data: { items: [], totalItems: mocks.proxyCount } }),
}));

vi.mock("@/hooks/use-backups", () => ({
	useBackupRecords: () => ({ data: mocks.backupRecords }),
}));

describe("ServerTabs", () => {
	beforeEach(() => {
		mocks.capabilities = [
			"host.apps.view",
			"containers.view",
			"proxies.view",
			"volumes.view",
			"backups.view",
		];
		mocks.isSuperuser = false;
		mocks.appCount = 9;
		mocks.containerCount = 128;
		mocks.processCount = 50;
		mocks.proxyCount = 23;
		mocks.backupRecords = [
			{ id: "b1", status: "failed" },
			{ id: "b2", status: "success" },
		];
	});

	it("renders all seven tabs with counters and destructive backup badge", () => {
		render(<ServerTabs serverID="srv1" active="overview" onChange={vi.fn()} />);

		expect(screen.getByRole("button", { name: "Overview" })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Apps/ })).toHaveTextContent("9");
		expect(screen.getByRole("button", { name: /^Containers/ })).toHaveTextContent("128");
		expect(screen.getByRole("button", { name: /^Processes/ })).toHaveTextContent("50");
		expect(screen.getByRole("button", { name: /^Network & proxy/ })).toHaveTextContent("23");
		expect(screen.getByRole("button", { name: "Storage" })).toBeInTheDocument();

		const backupsBtn = screen.getByRole("button", { name: /^Backups/ });
		expect(backupsBtn).toHaveTextContent("1");
		expect(backupsBtn.querySelector("span")).toHaveClass("text-destructive");
	});

	it("hides counter badges when count is zero", () => {
		mocks.appCount = 0;
		mocks.containerCount = 0;
		mocks.processCount = 0;
		mocks.proxyCount = 0;
		mocks.backupRecords = [{ id: "b2", status: "success" }];

		render(<ServerTabs serverID="srv1" active="overview" onChange={vi.fn()} />);

		expect(screen.getByRole("button", { name: "Apps" }).querySelector("span")).toBeNull();
		expect(screen.getByRole("button", { name: "Containers" }).querySelector("span")).toBeNull();
		expect(screen.getByRole("button", { name: "Processes" }).querySelector("span")).toBeNull();
		expect(
			screen.getByRole("button", { name: "Network & proxy" }).querySelector("span"),
		).toBeNull();
		expect(screen.getByRole("button", { name: "Backups" }).querySelector("span")).toBeNull();
	});

	it("hides tabs based on viewScope", () => {
		const { rerender } = render(
			<ServerTabs serverID="srv1" viewScope="docker" active="overview" onChange={vi.fn()} />,
		);
		expect(screen.queryByRole("button", { name: /^Apps/ })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Processes/ })).toBeNull();
		expect(screen.getByRole("button", { name: /^Containers/ })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Storage" })).toBeInTheDocument();

		rerender(
			<ServerTabs serverID="srv1" viewScope="server" active="overview" onChange={vi.fn()} />,
		);
		expect(screen.queryByRole("button", { name: /^Containers/ })).toBeNull();
		expect(screen.queryByRole("button", { name: "Storage" })).toBeNull();
		expect(screen.getByRole("button", { name: /^Apps/ })).toBeInTheDocument();
		expect(screen.getByRole("button", { name: /^Processes/ })).toBeInTheDocument();
	});
});
