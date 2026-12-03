import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkRail } from "../network-rail";

const mocks = vi.hoisted(() => ({
	capabilities: new Set<string>(),
	panel: vi.fn(),
	realtime: vi.fn(),
	networks: {} as Record<string, unknown>,
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (cap: string) => mocks.capabilities.has(cap),
}));
vi.mock("@/hooks/use-realtime", () => ({ useRealtime: mocks.realtime }));
vi.mock("@/hooks/use-networks", () => ({
	useServerNetworks: () => ({
		data: [],
		isPending: false,
		isError: false,
		refetch: vi.fn(),
		...mocks.networks,
	}),
}));
vi.mock("../docker-networks-panel", () => ({
	DockerNetworksPanel: (props: Record<string, unknown>) => {
		mocks.panel(props);
		return <p>networks panel</p>;
	},
}));

const container = {
	id: "c1",
	name: "traefik",
	status: "running",
	ports: { "80/tcp": [{ HostIp: "0.0.0.0", HostPort: "80" }] },
	networks: {},
};

function renderRail(extra: Partial<React.ComponentProps<typeof NetworkRail>> = {}) {
	return render(
		<NetworkRail
			serverId="s1"
			serverName="TakeFlow PROD"
			containers={[container] as never[]}
			containersKnown
			hostApps={[]}
			portsState={{ pending: false, failed: false }}
			isOffline={false}
			{...extra}
		/>,
	);
}

describe("NetworkRail", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.networks = {};
		mocks.capabilities = new Set([
			"networks.view",
			"networks.manage",
			"containers.view",
			"host.apps.view",
		]);
	});

	it("feeds the networks panel and lists the published ports", () => {
		renderRail();

		expect(mocks.panel.mock.lastCall?.[0]).toMatchObject({
			serverId: "s1",
			canManage: true,
			containers: [container],
		});
		expect(screen.getByText("80/tcp")).toBeInTheDocument();
		expect(mocks.realtime).toHaveBeenCalledWith("networks", undefined, true);
	});

	it("reports a retrying poll as failed instead of loading again", () => {
		mocks.networks = { data: undefined, isPending: true, isFetched: true };
		renderRail();

		expect(mocks.panel.mock.lastCall?.[0]).toMatchObject({ isPending: false, isError: true });
	});

	it("tells the networks panel why containers are unknown", () => {
		renderRail({
			containersKnown: false,
			portsState: { pending: false, failed: true, containersFailed: true },
		});
		expect(mocks.panel.mock.lastCall?.[0]).toMatchObject({
			containersReason: "Couldn't load containers",
		});

		mocks.capabilities.delete("containers.view");
		renderRail({ containersKnown: false });
		expect(mocks.panel.mock.lastCall?.[0]).toMatchObject({
			containersReason: "Missing containers.view",
		});
	});

	it("is read only while the server is offline", () => {
		renderRail({ isOffline: true });

		expect(mocks.panel.mock.lastCall?.[0]).toMatchObject({ canManage: false });
	});

	it("leaves out what the user cannot read", () => {
		mocks.capabilities = new Set(["host.apps.view"]);
		renderRail({ containersKnown: false });

		expect(screen.queryByText("networks panel")).not.toBeInTheDocument();
		expect(screen.getByText("Container ports need containers.view.")).toBeInTheDocument();
		expect(screen.queryByText("80/tcp")).not.toBeInTheDocument();
	});
});
