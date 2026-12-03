import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const collectionCalls = vi.hoisted(() => [] as Array<{ name: string; options: unknown }>);
const serversCalls = vi.hoisted(() => [] as boolean[]);
const healthChecks = vi.hoisted(() => ({ data: [] as unknown[], isLoading: false }));

const mockCan = vi.hoisted(() => vi.fn<(capability: string) => boolean>());

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: (capability: string) => mockCan(capability),
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: (enabled = true) => {
		serversCalls.push(enabled);
		return {
			data: [
				{ id: "srv-1", name: "fra-prod-01", hostname: "fra-prod-01" },
				{ id: "srv-2", name: "iad-prod-02", hostname: "iad-prod-02" },
			],
		};
	},
}));

vi.mock("@/hooks/use-health-checks", () => ({
	useHealthChecks: () => healthChecks,
	useHealthCheckLogs: () => ({ data: { items: [], total_items: 0 }, isLoading: false }),
	useCreateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useDeleteHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useTriggerHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (name: string, options?: unknown) => {
		collectionCalls.push({ name, options });
		return { data: { items: [], totalItems: 0, totalPages: 0 }, isLoading: false };
	},
}));

import HealthChecksPage from "../health-checks";

describe("HealthChecksPage", () => {
	beforeEach(() => {
		healthChecks.data = [];
		collectionCalls.length = 0;
		serversCalls.length = 0;
		mockCan.mockImplementation(() => true);
	});

	it.each([
		{ capability: true, count: 1 },
		{ capability: false, count: 0 },
	])("offers the write controls only with health.manage: $capability", ({ capability, count }) => {
		mockCan.mockImplementation((name) => name !== "health.manage" || capability);
		healthChecks.data = [
			{ id: "1", name: "api http", status: "healthy", enabled: true, target_type: "container" },
		];
		render(
			<QueryClientProvider client={new QueryClient()}>
				<MemoryRouter>
					<HealthChecksPage />
				</MemoryRouter>
			</QueryClientProvider>,
		);

		expect(screen.queryAllByRole("button", { name: /new check/i })).toHaveLength(count);
		for (const title of ["Trigger now", "Edit", "Delete"]) {
			expect(screen.queryAllByTitle(title)).toHaveLength(count);
		}
		expect(screen.getByTitle("View logs")).toBeInTheDocument();
	});

	it.each([
		{ capability: true, count: 1 },
		{ capability: false, count: 0 },
	])("offers the first check only with health.manage: $capability", ({ capability, count }) => {
		mockCan.mockImplementation((name) => name !== "health.manage" || capability);
		render(
			<QueryClientProvider client={new QueryClient()}>
				<MemoryRouter>
					<HealthChecksPage />
				</MemoryRouter>
			</QueryClientProvider>,
		);

		expect(screen.getByText("No health checks configured.")).toBeInTheDocument();
		expect(
			screen.queryAllByRole("button", { name: "Create your first health check" }),
		).toHaveLength(count);
	});

	it("offers the host app target and reads servers from /api/dk/servers instead of PocketBase servers collection", async () => {
		const user = userEvent.setup();
		const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

		render(
			<QueryClientProvider client={queryClient}>
				<MemoryRouter>
					<HealthChecksPage />
				</MemoryRouter>
			</QueryClientProvider>,
		);

		expect(collectionCalls.some((call) => call.name === "servers")).toBe(false);

		await user.click(screen.getByRole("button", { name: /new check/i }));

		expect(serversCalls).toContain(true);
		expect(collectionCalls.some((call) => call.name === "servers")).toBe(false);

		const triggers = screen.getAllByRole("combobox");
		await user.click(triggers[1]);
		expect((await screen.findAllByText("fra-prod-01")).length).toBeGreaterThan(0);

		await user.keyboard("{Escape}");
		await user.click(triggers[0]);
		expect((await screen.findAllByText("Application")).length).toBeGreaterThan(0);
	});

	it("hides the auto-restart badge for host app checks", async () => {
		healthChecks.data = [
			{
				id: "1",
				name: "nginx http",
				status: "healthy",
				enabled: true,
				target_type: "host_app",
				app_source: "systemd",
				app_name: "nginx.service",
				port: 8080,
				url_path: "/health",
				interval_seconds: 30,
				auto_restart: true,
			},
			{
				id: "2",
				name: "api http",
				status: "healthy",
				enabled: true,
				target_type: "container",
				port: 3000,
				url_path: "/",
				interval_seconds: 30,
				auto_restart: true,
			},
		];
		const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

		render(
			<QueryClientProvider client={queryClient}>
				<MemoryRouter>
					<HealthChecksPage />
				</MemoryRouter>
			</QueryClientProvider>,
		);

		expect(await screen.findByText("nginx http")).toBeTruthy();
		const hostCard = screen.getByText("nginx http").closest('[data-slot="card"]') as HTMLElement;
		const containerCard = screen.getByText("api http").closest('[data-slot="card"]') as HTMLElement;
		expect(within(hostCard).queryByText("Auto-restart")).toBeNull();
		expect(within(containerCard).getByText("Auto-restart")).toBeTruthy();
	});
});
