import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePinnedServers } from "@/hooks/use-pinned-servers";
import type { ServerRecord } from "@/types/pocketbase";
import { ServerSwitcher } from "../server-switcher";

const mocks = vi.hoisted(() => ({
	servers: [] as ServerRecord[],
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: mocks.servers }),
}));

function server(id: string, name: string): ServerRecord {
	return {
		id,
		collectionId: "servers",
		collectionName: "servers",
		created: "",
		updated: "",
		name,
		hostname: name,
		ip_address: "10.0.0.1",
		os: "linux",
		arch: "amd64",
		docker_version: "",
		agent_version: "0.11.0",
		agent_runtime: "host",
		status: "online",
		orchestrator: "none",
		last_seen: "",
		enrolled_at: "",
		labels: {},
		cert_expires_at: "",
		description: "",
		cpu_model: "",
		cpu_cores: 0,
		mem_total: 0,
		current_cpu: 0,
		current_ram: 0,
		current_disk: 0,
		uptime_seconds: 0,
		tags: [],
		connectivity_status: "healthy",
		connectivity_checked_at: "",
		connectivity_latency_ms: 0,
		connectivity_details: null,
		view_scope: "auto",
	};
}

describe("ServerSwitcher", () => {
	beforeEach(() => {
		localStorage.clear();
		mocks.servers = [
			server("srv1", "TakeFlow PROD"),
			server("srv2", "TakeFlow DEV"),
			server("srv3", "Servidor EVEO"),
		];
	});

	it("lists the servers with the pinned ones on top", async () => {
		localStorage.setItem("dockeeper.pinned-servers", JSON.stringify(["srv3"]));
		const user = userEvent.setup();

		render(
			<MemoryRouter>
				<ServerSwitcher server={mocks.servers[0]} />
			</MemoryRouter>,
		);

		expect(screen.getByRole("heading", { level: 1, name: "TakeFlow PROD" })).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Switch server" }));

		const items = screen.getAllByRole("menuitem");
		expect(items.map((item) => item.textContent)).toEqual([
			"Servidor EVEO1",
			"TakeFlow PROD2",
			"TakeFlow DEV3",
		]);
	});

	it("persists the pin in the local storage", () => {
		const { result } = renderHook(() => usePinnedServers());

		act(() => {
			result.current.toggle("srv2");
		});

		expect(localStorage.getItem("dockeeper.pinned-servers")).toBe('["srv2"]');
		expect(result.current.isPinned("srv2")).toBe(true);
	});

	it("shares pin state across hook instances immediately", () => {
		const first = renderHook(() => usePinnedServers());
		const second = renderHook(() => usePinnedServers());

		act(() => {
			first.result.current.toggle("srv1");
			first.result.current.toggle("srv3");
		});

		expect(second.result.current.pinned).toEqual(["srv1", "srv3"]);
		expect(second.result.current.isPinned("srv1")).toBe(true);
	});
});
