import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import NetworksPage from "../networks";
import VolumesPage from "../volumes";
import ComposePage from "../compose";

const collectionCalls: [string, Record<string, unknown>][] = [];

vi.mock("@/hooks/use-realtime", () => ({ useRealtime: () => {} }));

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
		return { data: { items: [], totalItems: 0 }, isLoading: false };
	},
}));

vi.mock("@/hooks/use-compose", () => ({
	useImportStacks: () => ({ mutate: vi.fn(), isPending: false }),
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

		expect(filterFor("compose_stacks")).toContain("server = 's1'");
		expect(screen.queryByText("takeflow")).not.toBeInTheDocument();
		expect(screen.getByRole("link", { name: /create stack/i })).toHaveAttribute(
			"href",
			"/compose/create?server=s1",
		);
	});
});
