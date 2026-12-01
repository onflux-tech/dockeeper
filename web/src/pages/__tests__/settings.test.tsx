import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import SettingsPage from "../settings";

vi.mock("@/components/server/agent-update-queue", () => ({
	AgentVersionsPanel: () => <div data-testid="agent-versions-panel" />,
}));

vi.mock("@/hooks/use-settings", () => ({
	useSettings: () => ({ data: [], isLoading: false }),
	useSaveSettings: () => ({ mutate: vi.fn(), isPending: false }),
	useChangePassword: () => ({ mutate: vi.fn(), isPending: false }),
	useHealth: () => ({ data: { version: "0.11.0", commit: "abc123", status: "ok" } }),
	useEnrollmentToken: () => ({ data: undefined }),
	useRegenerateEnrollmentToken: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateCheck: () => ({ mutate: vi.fn(), isPending: false, data: undefined }),
	getSettingValue: () => "",
	useRegistryCredentials: () => ({ data: [], isLoading: false }),
	useCreateRegistryCredential: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateRegistryCredential: () => ({ mutate: vi.fn(), isPending: false }),
	useDeleteRegistryCredential: () => ({ mutate: vi.fn(), isPending: false }),
	useRetentionSettings: () => ({ data: undefined, isLoading: false }),
	useUpdateRetention: () => ({ mutate: vi.fn(), isPending: false }),
	useBlackoutWindows: () => ({ data: [], isLoading: false }),
	useCreateBlackoutWindow: () => ({ mutate: vi.fn(), isPending: false }),
	useUpdateBlackoutWindow: () => ({ mutate: vi.fn(), isPending: false }),
	useDeleteBlackoutWindow: () => ({ mutate: vi.fn(), isPending: false }),
}));

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("SettingsPage", () => {
	it("renders the Agent versions tab when tab=agents", () => {
		render(
			<MemoryRouter initialEntries={["/settings?tab=agents"]}>
				<Routes>
					<Route path="/settings" element={<SettingsPage />} />
				</Routes>
			</MemoryRouter>,
			{ wrapper },
		);

		expect(screen.getByRole("tab", { name: /Agent versions/ })).toHaveAttribute(
			"aria-selected",
			"true",
		);
		expect(screen.getByTestId("agent-versions-panel")).toBeInTheDocument();
		expect(screen.getByRole("tablist").parentElement).toHaveClass(
			"w-full",
			"max-w-full",
			"overflow-x-auto",
			"overflow-y-hidden",
		);
	});
});
