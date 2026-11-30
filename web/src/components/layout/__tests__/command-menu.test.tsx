import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth-store";
import { useGlobalSearch, type SearchResultGroup } from "@/hooks/use-global-search";
import { CommandMenu } from "../command-menu";

const navigateMock = vi.fn();

vi.mock("react-router", async () => {
	const actual = await vi.importActual<typeof import("react-router")>("react-router");
	return { ...actual, useNavigate: () => navigateMock };
});

const searchState: {
	results: SearchResultGroup[];
	isLoading: boolean;
	isError: boolean;
	error: Error | null;
	debouncedQuery: string;
	refetch: ReturnType<typeof vi.fn>;
} = {
	results: [],
	isLoading: false,
	isError: false,
	error: null,
	debouncedQuery: "",
	refetch: vi.fn(),
};

const scopeState: { serverId?: string; serverName?: string } = {};

vi.mock("@/hooks/use-global-search", () => ({
	useGlobalSearch: vi.fn(() => searchState),
}));

vi.mock("@/hooks/use-server-scope", () => ({
	useServerScope: () => scopeState,
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [
			{ id: "s1", name: "TakeFlow PROD", hostname: "takeflow" },
			{ id: "s2", name: "Automatus", hostname: "automatos" },
		],
	}),
}));

function setAdmin(capabilities: string[]) {
	useAuthStore.setState({
		isAuthenticated: true,
		isLoading: false,
		admin: {
			id: "u1",
			email: "joseph@example.com",
			created: "",
			updated: "",
			is_superuser: false,
			capabilities,
		},
	});
}

function resetSearch() {
	searchState.results = [];
	searchState.isLoading = false;
	searchState.isError = false;
	searchState.error = null;
	searchState.debouncedQuery = "";
	searchState.refetch = vi.fn();
}

function openPalette() {
	fireEvent.keyDown(document, { key: "k", ctrlKey: true });
}

function group(overrides: Partial<SearchResultGroup> = {}): SearchResultGroup {
	return {
		type: "containers",
		label: "Containers",
		total: 1,
		viewAllHref: "/containers?search=postgres",
		items: [{ id: "c1", name: "postgres-main", subtitle: "running", href: "/containers/c1" }],
		...overrides,
	};
}

describe("command menu", () => {
	beforeEach(() => {
		resetSearch();
		scopeState.serverId = undefined;
		scopeState.serverName = undefined;
		navigateMock.mockClear();
		setAdmin([
			"servers.view",
			"containers.view",
			"alerts.view",
			"events.view",
			"settings.view",
			"host.apps.view",
			"networks.view",
			"proxies.view",
			"volumes.view",
			"compose.view",
			"backups.view",
		]);
	});

	it("shows the navigation commands when empty", () => {
		render(<CommandMenu />);
		openPalette();

		expect(screen.getByText("Navigate")).toBeInTheDocument();
		expect(screen.getByText("Overview")).toBeInTheDocument();
		expect(screen.getByText("Servers")).toBeInTheDocument();
		expect(screen.getByText("Alerts")).toBeInTheDocument();
		expect(screen.getByText("Activity")).toBeInTheDocument();
		expect(screen.getByText("Settings")).toBeInTheDocument();
	});

	it("hides commands without the capability", () => {
		setAdmin(["servers.view"]);
		render(<CommandMenu />);
		openPalette();

		expect(screen.queryByText("Alerts")).not.toBeInTheDocument();
	});

	it("stays in the empty state with one character", async () => {
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "p");

		expect(screen.getByText("Navigate")).toBeInTheDocument();
		expect(screen.queryByText("Searching...")).not.toBeInTheDocument();
		expect(screen.queryByText("No results found.")).not.toBeInTheDocument();
	});

	it("navigates to a search result", async () => {
		searchState.results = [group()];
		searchState.debouncedQuery = "postgres";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "postgres");
		await user.click(screen.getByText("postgres-main"));

		expect(navigateMock).toHaveBeenCalledWith("/containers/c1");
	});

	it("normalizes a legacy resource href", async () => {
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		searchState.results = [
			group({
				type: "networks",
				label: "Networks",
				viewAllHref: "/networks?search=db&server=s1",
				items: [
					{ id: "n1", name: "db-net", subtitle: "bridge", href: "/networks?search=db&server=s1" },
				],
			}),
		];
		searchState.debouncedQuery = "db";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "db");
		await user.click(screen.getByText("db-net"));

		expect(navigateMock).toHaveBeenCalledWith("/servers/s1/networks?search=db");
	});

	it("offers view all for a truncated group", async () => {
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		searchState.results = [group({ total: 12, viewAllHref: "/networks?search=db&server=s1" })];
		searchState.debouncedQuery = "db";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "db");
		await user.click(screen.getByText("View all 12"));

		expect(navigateMock).toHaveBeenCalledWith("/servers/s1/networks?search=db");
	});

	it("hides server-only groups without a scope", async () => {
		searchState.results = [
			group({
				type: "networks",
				label: "Networks",
				viewAllHref: "/networks?search=db",
				items: [{ id: "n1", name: "db-net", subtitle: "bridge", href: "/networks?search=db" }],
			}),
		];
		searchState.debouncedQuery = "db";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "db");

		expect(screen.queryByText("db-net")).not.toBeInTheDocument();
		expect(screen.getByText("No results found.")).toBeInTheDocument();
		expect(
			screen.getByText(
				"Open a server to search its networks, volumes, compose stacks and proxy routes.",
			),
		).toBeInTheDocument();
	});

	it("shows the searching state", async () => {
		searchState.isLoading = true;
		searchState.debouncedQuery = "";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "po");

		expect(screen.getByText("Searching...")).toBeInTheDocument();
	});

	it("shows the empty search state and clears the scope", async () => {
		searchState.debouncedQuery = "zzz";
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "zzz");

		expect(screen.getByText("No results found.")).toBeInTheDocument();
		await user.click(screen.getByText("Search all servers"));

		await waitFor(() => {
			expect(vi.mocked(useGlobalSearch)).toHaveBeenLastCalledWith("zzz", undefined, true);
		});
	});

	it("retries a failed search", async () => {
		searchState.isError = true;
		searchState.error = new Error("boom");
		searchState.debouncedQuery = "post";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "post");
		await user.click(screen.getByRole("button", { name: /retry/i }));

		expect(searchState.refetch).toHaveBeenCalled();
	});

	it("does not search without containers.view", async () => {
		setAdmin(["servers.view"]);
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		await user.type(screen.getByPlaceholderText(/search or run a command/i), "post");

		expect(screen.getByText("Search unavailable")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
		expect(vi.mocked(useGlobalSearch)).toHaveBeenLastCalledWith("post", undefined, false);
	});

	it("scopes the search to the current server", async () => {
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		expect(await screen.findByText("TakeFlow PROD")).toBeInTheDocument();
		await user.type(screen.getByPlaceholderText(/search or run a command/i), "post");

		expect(vi.mocked(useGlobalSearch)).toHaveBeenLastCalledWith("post", "s1", true);
	});

	it("clears the scope with backspace", async () => {
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		render(<CommandMenu />);
		openPalette();

		const input = screen.getByPlaceholderText(/search or run a command/i);
		expect(await screen.findByText("TakeFlow PROD")).toBeInTheDocument();

		fireEvent.keyDown(input, { key: "Backspace" });
		await waitFor(() => {
			expect(vi.mocked(useGlobalSearch)).toHaveBeenLastCalledWith("", undefined, true);
		});
	});

	it("clears the scope with tab", async () => {
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		const input = screen.getByPlaceholderText(/search or run a command/i);
		expect(await screen.findByText("TakeFlow PROD")).toBeInTheDocument();

		await user.type(input, "p");
		fireEvent.keyDown(input, { key: "Tab" });
		await waitFor(() => {
			expect(vi.mocked(useGlobalSearch)).toHaveBeenLastCalledWith("p", undefined, true);
		});
	});

	it("lists the server sections and switch target", async () => {
		setAdmin(["servers.view", "networks.view"]);
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		const user = userEvent.setup();
		render(<CommandMenu />);
		openPalette();

		expect(await screen.findByText("Go to · TakeFlow PROD")).toBeInTheDocument();
		expect(screen.getByText("Networks")).toBeInTheDocument();
		expect(screen.queryByText("Proxies")).not.toBeInTheDocument();
		expect(screen.getByText("Switch server")).toBeInTheDocument();
		expect(screen.getByText("Automatus")).toBeInTheDocument();

		await user.click(screen.getByText("Networks"));
		expect(navigateMock).toHaveBeenCalledWith("/servers/s1/networks");
	});

	it("focuses the input when the palette opens with a scope", async () => {
		scopeState.serverId = "s1";
		scopeState.serverName = "TakeFlow PROD";
		render(<CommandMenu />);
		openPalette();

		const input = screen.getByPlaceholderText(/search or run a command/i);
		expect(await screen.findByText("TakeFlow PROD")).toBeInTheDocument();
		expect(input).toHaveAccessibleName("Command Palette");
		await waitFor(() => expect(input).toHaveFocus());
	});
});
