import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DockerNetworksPanel } from "../docker-networks-panel";

vi.mock("@/components/networks/connect-dialog", () => ({
	ConnectDialog: (props: { network: { name: string }; containers: { name: string }[] }) => (
		<p data-testid="connect">
			{props.network.name}:{props.containers.map((c) => c.name).join(",")}
		</p>
	),
}));

vi.mock("@/components/networks/disconnect-dialog", () => ({
	DisconnectDialog: (props: { network: { name: string }; containers: { name: string }[] }) => (
		<p data-testid="disconnect">
			{props.network.name}:{props.containers.map((c) => c.name).join(",")}
		</p>
	),
}));

vi.mock("@/components/networks/remove-network-dialog", () => ({
	RemoveNetworkDialog: (props: {
		network: { name: string };
		connected: number | null;
		unknownReason?: string;
	}) => (
		<p data-testid="remove" data-reason={props.unknownReason}>
			{props.network.name}:{String(props.connected)}
		</p>
	),
}));

vi.mock("@/components/networks/create-network-dialog", () => ({
	CreateNetworkDialog: () => <p data-testid="create" />,
}));

const network = (name: string, extra = {}) => ({
	id: name,
	name,
	driver: "bridge",
	subnet: "172.18.0.0/16",
	internal: false,
	...extra,
});

const container = (name: string, networks: string[]) => ({
	id: name,
	name,
	status: "running",
	networks: Object.fromEntries(networks.map((n) => [n, {}])),
});

const networks = [
	network("api_default"),
	network("bridge"),
	network("data_internal", { internal: true }),
	network("host", { driver: "host", subnet: "" }),
	network("proxy"),
	network("zz_idle"),
] as never[];

const containers = [
	container("web", ["proxy", "api_default"]),
	container("api", ["proxy"]),
	container("db", ["data_internal"]),
] as never[];

function renderPanel(props: Partial<React.ComponentProps<typeof DockerNetworksPanel>> = {}) {
	return render(
		<DockerNetworksPanel
			serverId="s1"
			serverName="TakeFlow PROD"
			networks={networks}
			containers={containers}
			canManage
			isPending={false}
			isError={false}
			onRetry={vi.fn()}
			{...props}
		/>,
	);
}

describe("DockerNetworksPanel without containers", () => {
	it("explains why connect is off and retries what failed", async () => {
		const user = userEvent.setup();
		const onRetryContainers = vi.fn();
		renderPanel({
			containers: null,
			containersReason: "Couldn't load containers",
			onRetryContainers,
		});

		const connect = screen.getByRole("button", { name: "Connect a container to proxy" });
		expect(connect).toBeDisabled();
		expect(connect.closest("[title]")).toHaveAttribute("title", "Couldn't load containers");
		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(onRetryContainers).toHaveBeenCalled();
	});

	it.each([
		["Couldn't load containers", "Couldn't load containers"],
		["Missing containers.view", "Unknown without containers.view"],
	])("tells the removal dialog why membership is unknown: %s", async (reason, shown) => {
		const user = userEvent.setup();
		renderPanel({ containers: null, containersReason: reason });

		await user.click(screen.getByRole("button", { name: "Actions for api_default" }));
		await user.click(screen.getByRole("menuitem", { name: "Remove network…" }));

		expect(screen.getByTestId("remove")).toHaveAttribute("data-reason", shown);
	});

	it("names the missing capability on disabled actions", async () => {
		const user = userEvent.setup();
		renderPanel({ containers: null, containersReason: "Missing containers.view" });

		expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Actions for proxy" }));
		for (const name of [/^Connect container/, /^Disconnect container/]) {
			expect(screen.getByRole("menuitem", { name })).toHaveAttribute(
				"title",
				"Missing containers.view",
			);
		}
	});
});

const rowNames = () =>
	screen.getAllByRole("listitem").map((row) => within(row).getByTestId("network-name").textContent);

async function openMenu(user: ReturnType<typeof userEvent.setup>, name: string) {
	await user.click(screen.getByRole("button", { name: `Actions for ${name}` }));
}

describe("DockerNetworksPanel", () => {
	it("lists the busiest networks first and reveals the rest", async () => {
		const user = userEvent.setup();
		renderPanel();

		expect(rowNames()).toEqual(["proxy", "api_default", "data_internal", "bridge", "host"]);
		expect(screen.getByText("internal")).toBeInTheDocument();
		expect(screen.getAllByText("built-in")).toHaveLength(2);

		await user.click(screen.getByRole("button", { name: "Show all 6" }));

		expect(rowNames()).toHaveLength(6);
	});

	it("offers connect and disconnect with the right containers", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Connect a container to proxy" }));
		expect(screen.getByTestId("connect")).toHaveTextContent("proxy:db");

		await openMenu(user, "api_default");
		expect(screen.getByText("api_default · bridge · 1 container")).toHaveClass("tracking-normal");
		expect(screen.getByRole("menuitem", { name: "Connect container…" })).toHaveClass(
			"[&_svg]:size-[15px]!",
		);
		expect(screen.getByRole("menuitem", { name: /Remove network…/ })).toHaveAttribute(
			"data-disabled",
		);
		await user.click(screen.getByRole("menuitem", { name: "Disconnect container…" }));
		expect(screen.getByTestId("disconnect")).toHaveTextContent("api_default:web");
	});

	it("protects the built-in networks", async () => {
		const user = userEvent.setup();
		renderPanel();

		expect(screen.getByRole("button", { name: "Connect a container to host" })).toBeDisabled();
		await openMenu(user, "bridge");

		expect(screen.getByText("bridge · Docker built-in")).toBeInTheDocument();
		expect(screen.getByRole("menuitem", { name: /Protected/ })).toHaveAttribute("data-disabled");
		expect(screen.getByRole("menuitem", { name: /Protected/ })).toHaveClass(
			"data-[disabled]:opacity-45",
		);
		expect(screen.queryByRole("menuitem", { name: /Remove network/ })).not.toBeInTheDocument();
	});

	it("removes an idle network", async () => {
		const user = userEvent.setup();
		renderPanel();
		await user.click(screen.getByRole("button", { name: "Show all 6" }));

		await openMenu(user, "zz_idle");
		await user.click(screen.getByRole("menuitem", { name: "Remove network…" }));

		expect(screen.getByTestId("remove")).toHaveTextContent("zz_idle:0");
	});

	it("keeps counts and membership out without the container list", async () => {
		const user = userEvent.setup();
		renderPanel({ containers: null });

		expect(screen.queryByTestId("network-count")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Connect a container to proxy" })).toBeDisabled();
		await openMenu(user, "proxy");
		expect(screen.getByRole("menuitem", { name: "Connect container…" })).toHaveAttribute(
			"data-disabled",
		);
		expect(screen.getByRole("menuitem", { name: "Disconnect container…" })).toHaveAttribute(
			"data-disabled",
		);
		expect(screen.getByRole("menuitem", { name: "Remove network…" })).not.toHaveAttribute(
			"data-disabled",
		);
	});

	it("is read only without networks.manage", () => {
		renderPanel({ canManage: false });

		expect(screen.queryByRole("button", { name: "New" })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Actions for/ })).not.toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Connect a container/ })).not.toBeInTheDocument();
	});

	it("shows the load error with a retry", async () => {
		const user = userEvent.setup();
		const onRetry = vi.fn();
		renderPanel({ networks: [], isError: true, onRetry });

		await user.click(screen.getByRole("button", { name: "Retry" }));

		expect(screen.getByText("Couldn't load networks")).toBeInTheDocument();
		expect(onRetry).toHaveBeenCalled();
	});
});
