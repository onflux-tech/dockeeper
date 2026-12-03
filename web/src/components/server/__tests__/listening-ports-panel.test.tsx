import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ListeningPort } from "@/lib/listening-ports";
import { ListeningPortsPanel } from "../listening-ports-panel";

const port = (
	number: number,
	owner: string,
	extra: Partial<ListeningPort> = {},
): ListeningPort => ({
	key: `${number}/tcp`,
	port: number,
	protocol: "tcp",
	owner,
	ownerKind: "container",
	addressKind: "all",
	address: "0.0.0.0",
	...extra,
});

const ports = [
	port(80, "traefik"),
	port(443, "traefik"),
	port(8080, "traefik", { addressKind: "loopback", address: "127.0.0.1" }),
	port(22, "ssh.service", { ownerKind: "systemd", addressKind: "none", address: "—" }),
	port(3000, "relay", { ownerKind: "pm2", addressKind: "none", address: "—" }),
	port(9100, "node_exporter", { ownerKind: "process", addressKind: "none", address: "—" }),
];

describe("ListeningPortsPanel", () => {
	it("retries ports that failed to load, fully or partly", async () => {
		const user = userEvent.setup();
		const onRetry = vi.fn();
		const view = render(
			<ListeningPortsPanel
				ports={[]}
				containersKnown
				hostKnown
				isPending={false}
				failed
				onRetry={onRetry}
			/>,
		);

		await user.click(screen.getByRole("button", { name: "Retry" }));
		view.rerender(
			<ListeningPortsPanel
				ports={ports}
				containersKnown
				hostKnown
				isPending={false}
				failed
				onRetry={onRetry}
			/>,
		);
		await user.click(screen.getByRole("button", { name: "Retry" }));

		expect(onRetry).toHaveBeenCalledTimes(2);
	});

	it("shows owner and bind address, five at a time", async () => {
		const user = userEvent.setup();
		render(<ListeningPortsPanel ports={ports} containersKnown hostKnown isPending={false} />);

		expect(
			screen.getByText("Bind address comes from Docker. Host app ports are reported without one."),
		).toBeInTheDocument();
		expect(screen.getAllByRole("listitem")).toHaveLength(5);
		const loopback = screen.getAllByRole("listitem")[2] as HTMLElement;
		expect(within(loopback).getByText("8080/tcp")).toBeInTheDocument();
		expect(within(loopback).getByText("127.0.0.1")).toHaveClass("text-subtle");

		await user.click(screen.getByRole("button", { name: "Show all 6" }));

		expect(screen.getAllByRole("listitem")).toHaveLength(6);
	});

	it("does not count what failed to load and says when the list is partial", () => {
		const { rerender } = render(
			<ListeningPortsPanel ports={[]} containersKnown hostKnown isPending={false} failed />,
		);

		const panel = screen.getByRole("region", { name: "Listening ports" });
		expect(within(panel).getByText("Couldn't load ports")).toBeInTheDocument();
		expect(within(panel).queryByText("0")).not.toBeInTheDocument();

		rerender(
			<ListeningPortsPanel
				ports={[]}
				containersKnown
				hostKnown
				isPending={false}
				failed
				onRetry={vi.fn()}
			/>,
		);
		const row = within(panel).getByText("Couldn't load ports").parentElement;
		expect(row).not.toBe(panel);
		expect(row).toContainElement(within(panel).getByRole("button", { name: "Retry" }));

		rerender(
			<ListeningPortsPanel ports={ports} containersKnown hostKnown isPending={false} failed />,
		);

		expect(within(panel).getByText("Some ports couldn't be loaded")).toBeInTheDocument();
	});

	it("says which ports are missing for lack of a capability", () => {
		render(
			<ListeningPortsPanel
				ports={[]}
				containersKnown={false}
				hostKnown={false}
				isPending={false}
			/>,
		);

		expect(
			screen.getByText("Container ports need containers.view. Host app ports need host.apps.view."),
		).toBeInTheDocument();
		expect(screen.getByText("No published ports")).toBeInTheDocument();
	});
});
