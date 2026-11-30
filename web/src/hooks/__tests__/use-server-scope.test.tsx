import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { useServerScope } from "../use-server-scope";

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({
		data: [{ id: "s1", name: "TakeFlow PROD", hostname: "takeflow" }],
	}),
}));

function Probe() {
	const { serverId, serverName } = useServerScope();
	return <div>{`${serverId ?? "none"}:${serverName ?? "none"}`}</div>;
}

function renderAt(path: string) {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<Probe />
		</MemoryRouter>,
	);
}

describe("useServerScope", () => {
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
});
