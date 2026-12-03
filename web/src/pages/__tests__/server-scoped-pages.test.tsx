import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import NetworksPage from "../networks";
import VolumesPage from "../volumes";
import ComposePage from "../compose";

const collectionCalls: [string, Record<string, unknown>][] = [];
const rows = vi.hoisted(() => ({
	networks: [] as unknown[],
	volumes: [] as unknown[],
	containers: undefined as unknown[] | undefined,
	scoped: undefined as unknown[] | undefined,
	refetching: false,
}));

vi.mock("@/components/networks/remove-network-dialog", () => ({
	RemoveNetworkDialog: (props: {
		network: { name: string };
		serverName: string;
		connected: number | null;
		unknownReason?: string;
	}) => (
		<p
			data-testid="remove-network"
			data-server={props.serverName}
			data-reason={props.unknownReason}
		>
			{props.network.name}:{String(props.connected)}
		</p>
	),
}));

vi.mock("@/components/cascade-delete-dialog", () => ({
	CascadeDeleteDialog: (props: { entityName: string; serverName?: string }) => (
		<p data-testid="remove-volume">
			{props.entityName}:{props.serverName}
		</p>
	),
}));
const composeStackCalls: (string | undefined)[] = [];

vi.mock("@/hooks/use-realtime", () => ({ useRealtime: () => {} }));

vi.mock("@/hooks/use-server-resources", () => ({
	useServerContainers: () => ({
		data: rows.scoped,
		isPending: rows.scoped === undefined,
		isFetched: true,
		isError: rows.scoped === undefined && !rows.refetching,
	}),
}));

vi.mock("@/components/networks/connect-dialog", () => ({
	ConnectDialog: (props: { containers: { name: string }[] }) => (
		<p data-testid="connect">{props.containers.map((c) => c.name).join(",")}</p>
	),
}));

vi.mock("@/components/networks/disconnect-dialog", () => ({
	DisconnectDialog: (props: { containers: { name: string }[] }) => (
		<p data-testid="disconnect">{props.containers.map((c) => c.name).join(",")}</p>
	),
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [{ id: "s1", name: "TakeFlow PROD", hostname: "takeflow", status: "online" }],
		isLoading: false,
	}),
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string, options: Record<string, unknown> = {}) => {
		collectionCalls.push([name, options]);
		if (name === "servers") {
			return {
				data: {
					items: [{ id: "s1", name: "TakeFlow PROD", hostname: "takeflow" }],
					totalItems: 1,
				},
				isLoading: false,
			};
		}
		if (name === "containers") {
			return {
				data: rows.containers ? { items: rows.containers, totalItems: 0 } : undefined,
				isLoading: false,
			};
		}
		const items = name === "networks" ? rows.networks : name === "volumes" ? rows.volumes : [];
		return { data: { items, totalItems: items.length }, isLoading: false };
	},
}));

vi.mock("@/hooks/use-compose", () => ({
	useComposeStacks: (serverId?: string) => {
		composeStackCalls.push(serverId);
		return { data: [], isLoading: false, isError: false, refetch: vi.fn() };
	},
	useComposeStack: () => ({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() }),
	useImportStacks: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useDeleteStack: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateStack: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useValidateCompose: () => ({ mutateAsync: vi.fn(), isPending: false }),
	streamComposeOp: vi.fn(),
}));

vi.mock("@/hooks/use-volumes", () => ({
	useCreateVolume: () => ({ mutate: vi.fn(), isPending: false }),
	useRemoveVolume: () => ({ mutate: vi.fn(), isPending: false }),
	useInspectVolume: () => ({ mutate: vi.fn(), isPending: false }),
}));

function renderPage(ui: ReactNode, path: string) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(
		<QueryClientProvider client={client}>
			<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
		</QueryClientProvider>,
	);
}

function filterFor(name: string): string {
	const call = collectionCalls.find(([collection]) => collection === name);
	return String(call?.[1].filter ?? "");
}

describe("server scoped pages", () => {
	beforeEach(() => {
		collectionCalls.length = 0;
		composeStackCalls.length = 0;
		rows.networks = [];
		rows.volumes = [];
		rows.containers = undefined;
		rows.scoped = undefined;
	});

	async function pick(item: string) {
		const user = userEvent.setup();
		const row = screen.getByRole("row", { name: /edge/ });
		await user.click(within(row).getByRole("button"));
		await user.click(screen.getByRole("menuitem", { name: item }));
	}

	const edge = [{ id: "n1", name: "edge", server: "s1", driver: "bridge" }];
	const scoped = [
		{ id: "c1", server: "s1", name: "web", networks: { edge: {} } },
		{ id: "c2", server: "s1", name: "db", networks: { other: {} } },
	];

	it("offers to connect only the containers outside the network", async () => {
		rows.networks = edge;
		rows.scoped = scoped;
		renderPage(<NetworksPage serverId="s1" />, "/servers/s1/networks");

		await pick("Connect Container");

		expect(screen.getByTestId("connect")).toHaveTextContent(/^db$/);
	});

	it("offers to disconnect only the members of the network", async () => {
		rows.networks = edge;
		rows.scoped = scoped;
		renderPage(<NetworksPage serverId="s1" />, "/servers/s1/networks");

		await pick("Disconnect Container");

		expect(screen.getByTestId("disconnect")).toHaveTextContent(/^web$/);
	});

	it("reads server names and containers through the capability routes", () => {
		rows.networks = edge;
		rows.scoped = scoped;
		renderPage(<NetworksPage serverId="s1" />, "/servers/s1/networks");
		renderPage(<VolumesPage serverId="s1" />, "/servers/s1/volumes");

		expect(collectionCalls.map(([name]) => name)).not.toContain("servers");
	});

	it("keeps connect and disconnect off while the containers are unknown", async () => {
		const user = userEvent.setup();
		rows.networks = edge;
		renderPage(<NetworksPage serverId="s1" />, "/servers/s1/networks");

		await user.click(within(screen.getByRole("row", { name: /edge/ })).getByRole("button"));

		for (const name of ["Connect Container", "Disconnect Container"]) {
			const item = screen.getByRole("menuitem", { name });
			expect(item).toHaveAttribute("data-disabled");
			expect(item).toHaveAttribute("title", "Couldn't load containers");
		}
	});

	it("does not claim a network is empty when containers can't be read", async () => {
		const user = userEvent.setup();
		rows.networks = [{ id: "n1", name: "edge", server: "s1", driver: "bridge" }];
		renderPage(<NetworksPage serverId="s1" />, "/servers/s1/networks");

		const row = screen.getByRole("row", { name: /edge/ });
		await user.click(within(row).getByRole("button"));
		await user.click(screen.getByRole("menuitem", { name: "Remove" }));

		expect(screen.getByTestId("remove-network")).toHaveTextContent("edge:null");
		expect(screen.getByTestId("remove-network")).toHaveAttribute("data-server", "TakeFlow PROD");
		expect(screen.getByTestId("remove-network").getAttribute("data-reason")).toMatch(/containers/);
	});

	it("keeps saying containers failed while they are polled again", async () => {
		const user = userEvent.setup();
		rows.refetching = true;
		rows.networks = [{ id: "n1", name: "edge", server: "s1", driver: "bridge" }];
		renderPage(<NetworksPage serverId="s1" />, "/servers/s1/networks");

		await user.click(within(screen.getByRole("row", { name: /edge/ })).getByRole("button"));
		await user.click(screen.getByRole("menuitem", { name: "Remove" }));

		expect(screen.getByTestId("remove-network")).toHaveAttribute(
			"data-reason",
			"Couldn't load containers",
		);
		rows.refetching = false;
	});

	it("opens the removal dialog for the volume of the row", async () => {
		const user = userEvent.setup();
		rows.volumes = [{ id: "v1", name: "data", server: "s1", driver: "local", size: 0 }];
		renderPage(<VolumesPage serverId="s1" />, "/servers/s1/volumes");

		const row = screen.getByRole("row", { name: /data/ });
		await user.click(within(row).getAllByRole("button")[1]!);

		expect(screen.getByTestId("remove-volume")).toHaveTextContent("data:TakeFlow PROD");
	});

	it("locks networks to the server", () => {
		renderPage(<NetworksPage serverId="s1" />, "/servers/s1/networks");

		expect(filterFor("networks")).toContain("server = 's1'");
		expect(screen.queryByText("takeflow")).not.toBeInTheDocument();
	});

	it("locks volumes to the server", () => {
		renderPage(<VolumesPage serverId="s1" />, "/servers/s1/volumes");

		expect(filterFor("volumes")).toContain("server = 's1'");
		expect(screen.queryByText("takeflow")).not.toBeInTheDocument();
	});

	it("locks compose to the server", () => {
		renderPage(<ComposePage serverId="s1" />, "/servers/s1/compose");

		expect(composeStackCalls).toContain("s1");
		expect(screen.queryByText("takeflow")).not.toBeInTheDocument();
		expect(screen.getByRole("link", { name: /create stack/i })).toHaveAttribute(
			"href",
			"/compose/create?server=s1",
		);
	});
});
