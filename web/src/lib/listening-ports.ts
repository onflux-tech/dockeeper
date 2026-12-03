import { asRecord, byContainerName, containerName, parseJson } from "@/lib/container-view";
import type { HostAppRecord, ServerContainer } from "@/types/pocketbase";

export type PortOwnerKind = "container" | HostAppRecord["source"];
export type AddressKind = "all" | "specific" | "loopback" | "none";

export interface ListeningPort {
	key: string;
	port: number;
	protocol: string;
	owner: string;
	ownerKind: PortOwnerKind;
	addressKind: AddressKind;
	address: string;
}

interface Binding {
	port: number;
	protocol: string;
	ip: string;
}

const EXPOSURE: Record<AddressKind, number> = { all: 0, specific: 1, loopback: 2, none: 3 };

function bindings(ports: unknown): Binding[] {
	const value = parseJson(ports);
	if (Array.isArray(value)) {
		return value.flatMap((entry) => {
			const item = asRecord(entry);
			const port = Number(item?.PublicPort);
			if (!(port > 0)) return [];
			return [{ port, protocol: String(item?.Type || "tcp"), ip: String(item?.IP ?? "") }];
		});
	}
	return Object.entries(asRecord(value) ?? {}).flatMap(([key, published]) => {
		const protocol = key.split("/")[1] || "tcp";
		if (!Array.isArray(published)) return [];
		return published.flatMap((entry) => {
			const item = asRecord(entry);
			const port = Number(item?.HostPort);
			if (!(port > 0)) return [];
			return [{ port, protocol, ip: String(item?.HostIp ?? "") }];
		});
	});
}

function addressOf(ip: string): Pick<ListeningPort, "addressKind" | "address"> {
	if (ip === "" || ip === "0.0.0.0" || ip === "::")
		return { addressKind: "all", address: "0.0.0.0" };
	if (ip === "::1" || ip.startsWith("127.")) return { addressKind: "loopback", address: ip };
	return { addressKind: "specific", address: ip };
}

export function listeningPorts(
	containers: ServerContainer[],
	hostApps: HostAppRecord[],
): ListeningPort[] {
	const rows = new Map<string, ListeningPort>();

	for (const container of [...containers].sort(byContainerName)) {
		if (container.status !== "running") continue;
		for (const binding of bindings(container.ports)) {
			const key = `${binding.port}/${binding.protocol}`;
			const next: ListeningPort = {
				key,
				port: binding.port,
				protocol: binding.protocol,
				owner: containerName(container),
				ownerKind: "container",
				...addressOf(binding.ip),
			};
			const current = rows.get(key);
			if (!current || EXPOSURE[next.addressKind] < EXPOSURE[current.addressKind]) {
				rows.set(key, next);
			}
		}
	}

	for (const app of [...hostApps].sort((a, b) => a.name.localeCompare(b.name))) {
		for (const port of app.ports ?? []) {
			const key = `${port}/tcp`;
			if (rows.has(key)) continue;
			rows.set(key, {
				key,
				port,
				protocol: "tcp",
				owner: app.name,
				ownerKind: app.source,
				addressKind: "none",
				address: "—",
			});
		}
	}

	return [...rows.values()].sort(
		(a, b) => EXPOSURE[a.addressKind] - EXPOSURE[b.addressKind] || a.port - b.port,
	);
}
