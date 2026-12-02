import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "@/stores/auth-store";
import App from "@/App";

vi.mock("@/components/layout/app-layout", async () => {
	const { Outlet } = await vi.importActual<typeof import("react-router")>("react-router");
	return { default: () => <Outlet /> };
});

vi.mock("@/pages/servers", () => ({ default: () => <div>servers-page</div> }));
vi.mock("@/pages/networks", () => ({
	default: ({ serverId }: { serverId?: string }) => <div>{`networks:${serverId ?? "none"}`}</div>,
}));
vi.mock("@/pages/volumes", () => ({
	default: ({ serverId }: { serverId?: string }) => <div>{`volumes:${serverId ?? "none"}`}</div>,
}));
vi.mock("@/pages/compose", () => ({
	default: ({ serverId }: { serverId?: string }) => <div>{`compose:${serverId ?? "none"}`}</div>,
}));
vi.mock("@/pages/proxies", async () => {
	const { Link, useSearchParams } =
		await vi.importActual<typeof import("react-router")>("react-router");
	const { useState } = await vi.importActual<typeof import("react")>("react");
	function ProxiesMock({ serverId }: { serverId?: string }) {
		const [params] = useSearchParams();
		const [initialSearch] = useState(() => params.get("search") ?? "");
		return (
			<div>
				<span>{`proxies:${serverId ?? "none"}`}</span>
				<span>{`initial:${initialSearch}`}</span>
				<Link to="?search=api">next query</Link>
			</div>
		);
	}
	return { default: ProxiesMock };
});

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
			<App />
		</MemoryRouter>,
	);
}

describe("server resource routes", () => {
	beforeEach(() =>
		setAdmin(["servers.view", "networks.view", "volumes.view", "compose.view", "proxies.view"]),
	);

	it("renders the four resources on their server routes", async () => {
		renderAt("/servers/s1/networks");
		expect(await screen.findByText("networks:s1")).toBeInTheDocument();

		renderAt("/servers/s1/volumes");
		expect(await screen.findByText("volumes:s1")).toBeInTheDocument();

		renderAt("/servers/s1/compose");
		expect(await screen.findByText("compose:s1")).toBeInTheDocument();

		renderAt("/servers/s1/proxies");
		expect(await screen.findByText("proxies:s1")).toBeInTheDocument();
	});

	it("redirects the legacy resource routes with a server", async () => {
		renderAt("/networks?server=s1&search=db");
		expect(await screen.findByText("networks:s1")).toBeInTheDocument();
	});

	it("falls back to the server list without a server", async () => {
		renderAt("/networks");
		expect(await screen.findByText("servers-page")).toBeInTheDocument();
	});

	it("keeps the pages for a manage-only admin", async () => {
		setAdmin([
			"servers.view",
			"networks.manage",
			"volumes.manage",
			"compose.manage",
			"proxies.manage",
		]);

		renderAt("/servers/s1/networks");
		expect(await screen.findByText("networks:s1")).toBeInTheDocument();

		renderAt("/servers/s1/volumes");
		expect(await screen.findByText("volumes:s1")).toBeInTheDocument();

		renderAt("/servers/s1/compose");
		expect(await screen.findByText("compose:s1")).toBeInTheDocument();

		renderAt("/servers/s1/proxies");
		expect(await screen.findByText("proxies:s1")).toBeInTheDocument();
	});

	it("blocks a role without the resource capability", async () => {
		setAdmin([]);
		renderAt("/servers/s1/networks");
		expect(
			await screen.findByRole("heading", { name: "You can't open Network" }),
		).toBeInTheDocument();
		expect(screen.getByText("No group")).toBeInTheDocument();
	});

	it("blocks a role without the compose capability", async () => {
		setAdmin([]);
		renderAt("/servers/s1/compose");
		expect(
			await screen.findByRole("heading", { name: "You can't open Stacks" }),
		).toBeInTheDocument();
	});

	it("blocks a role without the proxies capability", async () => {
		setAdmin([]);
		renderAt("/servers/s1/proxies");
		expect(
			await screen.findByRole("heading", { name: "You can't open Proxies" }),
		).toBeInTheDocument();
	});

	it("renders the servers page on the create route for a manager", async () => {
		setAdmin(["servers.manage"]);
		renderAt("/servers/create");
		expect(await screen.findByText("servers-page")).toBeInTheDocument();
	});

	it("blocks the create route without servers.manage", async () => {
		setAdmin(["servers.view"]);
		renderAt("/servers/create");
		expect(
			await screen.findByRole("heading", { name: "You can't open Servers" }),
		).toBeInTheDocument();
		expect(screen.getByText("servers.manage", { selector: "dd" })).toBeInTheDocument();
	});

	it("remounts proxies when only the query changes", async () => {
		const user = userEvent.setup();
		renderAt("/servers/s1/proxies?search=db");
		expect(await screen.findByText("initial:db")).toBeInTheDocument();

		await user.click(screen.getByRole("link", { name: "next query" }));

		expect(await screen.findByText("initial:api")).toBeInTheDocument();
	});
});
