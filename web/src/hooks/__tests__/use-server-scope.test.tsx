import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useServers } from "@/hooks/use-servers";
import { useAuthStore } from "@/stores/auth-store";
import { useServerScope } from "../use-server-scope";

vi.mock("@/hooks/use-servers", () => ({
	useServers: vi.fn(() => ({
		data: [{ id: "s1", name: "TakeFlow PROD", hostname: "takeflow" }],
	})),
}));

function Probe() {
	const { serverId, serverName } = useServerScope();
	return <div>{`${serverId ?? "none"}:${serverName ?? "none"}`}</div>;
}

function setAdmin(capabilities: string[]) {
	useAuthStore.setState({
		isAuthenticated: true,
		isLoading: false,
		admin: {
			id: "u1",
			email: "user@example.com",
			created: "",
			updated: "",
			is_superuser: false,
			capabilities,
		},
	});
}

function renderAt(path: string) {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<Probe />
		</MemoryRouter>,
	);
}

describe("useServerScope", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		useAuthStore.setState({ isAuthenticated: false, isLoading: false, admin: null });
	});

	it("reads the server from the pathname", () => {
		renderAt("/servers/s1");
		expect(screen.getByText("s1:TakeFlow PROD")).toBeInTheDocument();
	});

	it("reads the server from a nested route", () => {
		renderAt("/servers/s1/networks");
		expect(screen.getByText("s1:TakeFlow PROD")).toBeInTheDocument();
	});

	it("ignores the create route", () => {
		renderAt("/servers/create");
		expect(screen.getByText("none:none")).toBeInTheDocument();
	});

	it("returns no scope outside the server pages", () => {
		renderAt("/networks");
		expect(screen.getByText("none:none")).toBeInTheDocument();
	});

	it("does not load servers without servers.view", () => {
		setAdmin(["networks.view"]);
		renderAt("/servers/s1");
		expect(vi.mocked(useServers)).toHaveBeenCalledWith(false);
	});

	it("loads servers with servers.view", () => {
		setAdmin(["servers.view"]);
		renderAt("/servers/s1");
		expect(vi.mocked(useServers)).toHaveBeenCalledWith(true);
	});
});
