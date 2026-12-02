import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HealthCheckDialog, type HealthCheckDialogProps } from "../health-check-dialog";

const mocks = vi.hoisted(() => ({
	createMutate: vi.fn(),
	updateMutate: vi.fn(),
	collectionCalls: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/hooks/use-permissions", () => ({
	useHasCapability: () => true,
}));

vi.mock("@/hooks/use-servers", () => ({
	useServers: () => ({ data: [{ id: "srv-1", name: "Edge", hostname: "edge.internal" }] }),
}));

vi.mock("@/hooks/use-collection", () => ({
	useCollection: (collection: string, options?: Record<string, unknown>) => {
		mocks.collectionCalls.push({ collection, ...options });
		if (collection === "containers") {
			return {
				data: {
					items: [
						{ id: "c-1", server: "srv-1", name: "web" },
						{ id: "c-2", server: "srv-1", name: "worker" },
					],
				},
			};
		}
		return {
			data: {
				items: [{ id: "h-1", server: "srv-1", source: "systemd", name: "api.service" }],
			},
		};
	},
}));

vi.mock("@/hooks/use-health-checks", () => ({
	useCreateHealthCheck: () => ({ mutate: mocks.createMutate, isPending: false }),
	useUpdateHealthCheck: () => ({ mutate: mocks.updateMutate, isPending: false }),
}));

function portInput(): HTMLElement {
	const field = screen.getByText("Port").closest("div");
	if (!field) throw new Error("port field not found");
	return within(field).getByRole("spinbutton");
}

function renderDialog(props: Partial<HealthCheckDialogProps> = {}) {
	return render(
		<HealthCheckDialog
			open
			onOpenChange={() => {}}
			serverID="srv-1"
			initialName="Web"
			{...props}
		/>,
	);
}

describe("HealthCheckDialog containers and focus", () => {
	beforeEach(() => {
		mocks.collectionCalls = [];
	});

	it("asks for the containers of the chosen server only", () => {
		renderDialog({ initialContainer: "c-1" });

		const calls = mocks.collectionCalls.filter((call) => call.collection === "containers");
		expect(calls.at(-1)).toMatchObject({ filter: "server = 'srv-1'", perPage: 500 });
	});

	it("gives focus back to the element that asked for the form", async () => {
		const user = userEvent.setup();

		function Harness() {
			const [open, setOpen] = useState(false);
			const [back, setBack] = useState<HTMLElement | null>(null);
			return (
				<>
					<button ref={setBack} type="button">
						Route
					</button>
					<button type="button" onClick={() => setOpen(true)}>
						Add check
					</button>
					{open ? (
						<HealthCheckDialog
							open
							onOpenChange={(next) => setOpen(next)}
							serverID="srv-1"
							returnFocusTo={() => back}
						/>
					) : null}
				</>
			);
		}

		render(<Harness />);
		const focus = vi.spyOn(screen.getByRole("button", { name: "Route" }), "focus");
		await user.click(screen.getByRole("button", { name: "Add check" }));
		await user.keyboard("{Escape}");

		await waitFor(() => expect(screen.getByRole("button", { name: "Route" })).toHaveFocus());
		expect(focus).toHaveBeenCalledWith({ preventScroll: true });
	});
});

describe("HealthCheckDialog initial target", () => {
	beforeEach(() => {
		mocks.createMutate.mockReset();
		mocks.updateMutate.mockReset();
	});

	it("opens with the container, port and name already filled in", async () => {
		const user = userEvent.setup();
		renderDialog({ initialContainer: "c-1", initialPort: 8080 });

		const selected = screen
			.getAllByRole("combobox")
			.map((element) => element.textContent)
			.filter(Boolean);
		expect(selected).toContain("web");
		expect(portInput()).toHaveValue(8080);

		await user.click(screen.getByRole("button", { name: "Create" }));

		expect(mocks.createMutate).toHaveBeenCalledTimes(1);
		expect(mocks.createMutate.mock.calls[0]?.[0]).toMatchObject({
			name: "Web",
			server: "srv-1",
			container: "c-1",
			target_type: "container",
			check_type: "http",
			port: 8080,
		});
	});

	it("defaults the port to 80 when none is given", () => {
		renderDialog({ initialContainer: "c-1" });
		expect(portInput()).toHaveValue(80);
	});

	it("opens with a host app target", async () => {
		const user = userEvent.setup();
		renderDialog({
			initialTargetType: "host_app",
			initialAppSource: "systemd",
			initialAppName: "api.service",
			initialPort: 8081,
		});

		await user.click(screen.getByRole("button", { name: "Create" }));

		expect(mocks.createMutate.mock.calls[0]?.[0]).toMatchObject({
			target_type: "host_app",
			app_source: "systemd",
			app_name: "api.service",
			port: 8081,
		});
	});

	it("takes the new target when the owner remounts it with another key", async () => {
		const user = userEvent.setup();
		const { rerender } = render(
			<HealthCheckDialog
				key="container:c-1"
				open
				onOpenChange={() => {}}
				serverID="srv-1"
				initialName="Web"
				initialContainer="c-1"
			/>,
		);
		rerender(
			<HealthCheckDialog
				key="container:c-2"
				open
				onOpenChange={() => {}}
				serverID="srv-1"
				initialName="Worker"
				initialContainer="c-2"
			/>,
		);

		await user.click(screen.getByRole("button", { name: "Create" }));

		expect(mocks.createMutate.mock.calls[0]?.[0]).toMatchObject({
			name: "Worker",
			container: "c-2",
		});
	});
});
