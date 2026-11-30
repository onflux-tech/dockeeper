import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const healthChecks = vi.hoisted(() => ({ data: [] as unknown[], isLoading: false }));

vi.mock("@/hooks/use-health-checks", () => ({
	useHealthChecks: () => healthChecks,
	useHealthCheckLogs: () => ({ data: { items: [], total_items: 0 }, isLoading: false }),
	useCreateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useDeleteHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
	useTriggerHealthCheck: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: () => ({ data: { items: [], totalItems: 0, totalPages: 0 }, isLoading: false }),
}));

import HealthChecksPage from "../health-checks";

describe("HealthChecksPage", () => {
	beforeEach(() => {
		healthChecks.data = [];
	});

	it("offers the host app target in the health dialog", async () => {
		const user = userEvent.setup();
		const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

		render(
			<QueryClientProvider client={queryClient}>
				<MemoryRouter>
					<HealthChecksPage />
				</MemoryRouter>
			</QueryClientProvider>,
		);

		await user.click(screen.getByRole("button", { name: /new check/i }));

		const triggers = screen.getAllByRole("combobox");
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
