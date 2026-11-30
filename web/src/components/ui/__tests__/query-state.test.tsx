import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Server } from "lucide-react";
import type { FormEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "../button";
import { QueryState } from "../query-state";

describe("QueryState", () => {
	it("renders the default skeleton and the loading caption", () => {
		const { container } = render(<QueryState variant="loading" title="Loading servers" />);

		expect(screen.getByRole("status", { name: "Loading servers" })).toHaveAttribute(
			"aria-busy",
			"true",
		);
		expect(screen.getByText("Loading servers")).toBeInTheDocument();
		expect(screen.getByText("Loading servers")).not.toHaveAttribute("aria-hidden");
		expect(
			screen.getByRole("status").querySelector('[data-slot="query-state-content"]'),
		).not.toHaveClass("p-6");
		expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(4);
	});

	it("renders the skeleton passed by the page and hides the caption", () => {
		render(
			<QueryState variant="loading" title="Loading servers" caption={false}>
				<div data-testid="table-skeleton" />
			</QueryState>,
		);

		expect(screen.getByTestId("table-skeleton")).toBeInTheDocument();
		expect(screen.queryByText("Loading servers")).not.toBeInTheDocument();
	});

	it("keeps the default caption with a custom skeleton", () => {
		render(
			<QueryState variant="loading" title="Loading servers">
				<div data-testid="table-skeleton" />
			</QueryState>,
		);

		expect(screen.getByTestId("table-skeleton")).toBeInTheDocument();
		expect(screen.getByText("Loading servers")).toBeInTheDocument();
	});

	it("renders the empty state with a tone, a footer and a resized description", async () => {
		const user = userEvent.setup();
		const onAdd = vi.fn();
		const { container } = render(
			<QueryState
				variant="empty"
				icon={Server}
				title="No servers yet"
				description="Install the agent on a host."
				descriptionClassName="max-w-[380px]"
				tone="success"
				footer="6 alert rules active"
				className="py-8"
				action={<Button onClick={onAdd}>Add server</Button>}
			/>,
		);

		expect(screen.getByText("No servers yet")).toBeInTheDocument();
		expect(screen.getByText("Install the agent on a host.")).toHaveClass("max-w-[380px]");
		expect(screen.getByText("Install the agent on a host.")).not.toHaveClass("max-w-[300px]");
		expect(screen.getByText("6 alert rules active")).toBeInTheDocument();
		const root = container.querySelector('[data-slot="query-state"]');
		expect(root).toHaveClass("py-8");
		const tile = root?.querySelector(":scope > span");
		expect(tile).toHaveClass("bg-primary/12");
		expect(tile?.querySelector("svg")?.getAttribute("class")).toContain("lucide-server");
		expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Add server" }));
		expect(onAdd).toHaveBeenCalledTimes(1);
	});

	it("retries the failed query and keeps the secondary action", async () => {
		const user = userEvent.setup();
		const refetch = vi.fn();
		const onClose = vi.fn();
		render(
			<QueryState
				variant="error"
				title="Couldn't load servers"
				description="The manager didn't answer."
				onRetry={refetch}
				action={
					<Button variant="ghost" onClick={onClose}>
						Close
					</Button>
				}
			/>,
		);

		expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load servers");
		expect(screen.getByText("The manager didn't answer.")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Retry" }));
		await user.click(screen.getByRole("button", { name: "Close" }));

		expect(refetch).toHaveBeenCalledTimes(1);
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it("disables retry while fetching and keeps the secondary action enabled", () => {
		render(
			<QueryState
				variant="error"
				title="Couldn't load servers"
				onRetry={vi.fn()}
				retrying
				action={<Button onClick={vi.fn()}>Close</Button>}
			/>,
		);

		expect(screen.getByRole("button", { name: /retrying/i })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Close" })).toBeEnabled();
	});

	it("omits retry when there is no retry handler", () => {
		render(<QueryState variant="error" title="You can't see proxy routes" />);

		expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
		expect(screen.getByRole("alert").querySelector("svg")?.getAttribute("class")).toContain(
			"lucide-triangle-alert",
		);
	});

	it("renders the footer and a custom retry label", () => {
		render(
			<QueryState
				variant="error"
				title="Couldn't load servers"
				onRetry={vi.fn()}
				retryLabel="Try again"
				footer="Tried 2 times · live updates resume on their own"
			/>,
		);

		expect(
			screen.getByText("Tried 2 times · live updates resume on their own"),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
	});

	it("does not submit a surrounding form when retrying", async () => {
		const user = userEvent.setup();
		const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
		render(
			<form onSubmit={onSubmit}>
				<QueryState variant="error" title="Couldn't load settings" onRetry={vi.fn()} />
			</form>,
		);

		await user.click(screen.getByRole("button", { name: "Retry" }));
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("adds the dashed frame only when framed", () => {
		const { rerender } = render(<QueryState variant="empty" title="No servers yet" />);
		const root = screen.getByText("No servers yet").parentElement;
		expect(root).not.toHaveClass("border-dashed");
		expect(root?.querySelector(":scope > span")).toHaveClass("bg-secondary");
		expect(root?.querySelector(":scope > span")).not.toHaveClass("bg-primary/12");

		rerender(<QueryState variant="empty" title="No servers yet" framed />);
		expect(screen.getByText("No servers yet").parentElement).toHaveClass("border-dashed");

		rerender(<QueryState variant="loading" title="Loading servers" />);
		expect(screen.getByRole("status")).not.toHaveClass("border-dashed");

		rerender(<QueryState variant="loading" title="Loading servers" framed />);
		expect(screen.getByRole("status")).toHaveClass("border-dashed");
		expect(
			screen.getByRole("status").querySelector('[data-slot="query-state-content"]'),
		).toHaveClass("p-6");
	});

	it("calls the real query refetch from the retry button", async () => {
		const user = userEvent.setup();
		const rejections: Array<(error: Error) => void> = [];
		const queryFn = vi.fn(
			() =>
				new Promise<never>((_, reject) => {
					rejections.push(reject);
				}),
		);
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false, gcTime: 0 } },
		});

		function Harness() {
			const query = useQuery({ queryKey: ["servers"], queryFn });
			if (query.isLoadingError) {
				return (
					<QueryState
						variant="error"
						title="Couldn't load servers"
						onRetry={() => void query.refetch()}
					/>
				);
			}
			if (query.isPending) {
				return <QueryState variant="loading" title="Loading servers" />;
			}
			return null;
		}

		render(
			<QueryClientProvider client={client}>
				<Harness />
			</QueryClientProvider>,
		);

		await waitFor(() => expect(rejections).toHaveLength(1));
		await act(async () => {
			rejections[0](new Error("offline"));
		});

		const retry = await screen.findByRole("button", { name: "Retry" });
		await user.click(retry);

		expect(await screen.findByRole("status", { name: "Loading servers" })).toBeInTheDocument();
		await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));

		await act(async () => {
			rejections[1](new Error("offline"));
		});
	});

	it("keeps the content when a background refetch fails", async () => {
		const queryFn = vi
			.fn()
			.mockResolvedValueOnce(["srv1"])
			.mockRejectedValueOnce(new Error("offline"));
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } },
		});

		function Harness() {
			const query = useQuery({ queryKey: ["servers"], queryFn });
			if (query.isLoadingError) {
				return <QueryState variant="error" title="Couldn't load servers" />;
			}
			if (query.isPending) {
				return <QueryState variant="loading" title="Loading servers" />;
			}
			return <div>server list</div>;
		}

		render(
			<QueryClientProvider client={client}>
				<Harness />
			</QueryClientProvider>,
		);

		expect(await screen.findByText("server list")).toBeInTheDocument();

		await act(async () => {
			await client.refetchQueries({ queryKey: ["servers"] });
		});

		expect(screen.getByText("server list")).toBeInTheDocument();
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});
});
