import { describe, expect, it } from "vitest";
import { listeningPorts } from "../listening-ports";
import type { HostAppRecord, ServerContainer } from "@/types/pocketbase";

function container(name: string, ports: unknown, status = "running"): ServerContainer {
	return {
		id: name,
		server: "s1",
		container_id: name,
		name,
		image: "img",
		status,
		ports,
		volumes: [],
		networks: {},
		compose_project: "",
		compose_service: "",
	} as ServerContainer;
}

function app(name: string, source: HostAppRecord["source"], ports: number[]): HostAppRecord {
	return { id: name, name, source, ports } as HostAppRecord;
}

describe("listeningPorts", () => {
	it("joins published bindings with host app ports and orders by exposure", () => {
		const rows = listeningPorts(
			[
				container("traefik", {
					"80/tcp": [
						{ HostIp: "0.0.0.0", HostPort: "80" },
						{ HostIp: "::", HostPort: "80" },
					],
					"8080/tcp": [{ HostIp: "127.0.0.1", HostPort: "8080" }],
				}),
				container("dns", [{ IP: "10.0.0.5", PublicPort: 53, PrivatePort: 53, Type: "udp" }]),
				container("old", { "9999/tcp": [{ HostIp: "0.0.0.0", HostPort: "9999" }] }, "exited"),
				container("quiet", { "5432/tcp": null }),
			],
			[app("node_exporter.service", "systemd", [9100]), app("proxy", "process", [80])],
		);

		expect(
			rows.map((row) => [row.key, row.owner, row.ownerKind, row.addressKind, row.address]),
		).toEqual([
			["80/tcp", "traefik", "container", "all", "0.0.0.0"],
			["53/udp", "dns", "container", "specific", "10.0.0.5"],
			["8080/tcp", "traefik", "container", "loopback", "127.0.0.1"],
			["9100/tcp", "node_exporter.service", "systemd", "none", "—"],
		]);
	});

	it("keeps the widest address when a port is bound more than once", () => {
		const rows = listeningPorts(
			[
				container("a", { "80/tcp": [{ HostIp: "127.0.0.1", HostPort: "3000" }] }),
				container("b", { "80/tcp": [{ HostIp: "", HostPort: "3000" }] }),
			],
			[],
		);

		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ owner: "b", addressKind: "all", address: "0.0.0.0" });
	});

	it("reads ports stored as a JSON string and treats ::1 as loopback", () => {
		const rows = listeningPorts(
			[container("web", JSON.stringify({ "80/tcp": [{ HostIp: "::1", HostPort: "8000" }] }))],
			[],
		);

		expect(rows[0]).toMatchObject({ port: 8000, protocol: "tcp", addressKind: "loopback" });
	});
});
