export interface AddressingCheck {
	ok: boolean;
	message: string;
}

interface Range {
	base: number;
	prefix: number;
}

const INVALID_SUBNET = "Subnet must look like 172.20.0.0/16.";

function parseAddress(value: string): number | null {
	const parts = value.split(".");
	if (parts.length !== 4) return null;
	let result = 0;
	for (const part of parts) {
		if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return null;
		result = result * 256 + Number(part);
	}
	return result;
}

function parseRange(value: string): Range | null {
	const [address = "", prefix = ""] = value.split("/");
	const base = parseAddress(address);
	if (base === null || !/^\d{1,2}$/.test(prefix) || Number(prefix) > 32) return null;
	return { base, prefix: Number(prefix) };
}

function networkOf(address: number, prefix: number): number {
	const size = 2 ** (32 - prefix);
	return Math.floor(address / size);
}

function overlaps(a: Range, b: Range): boolean {
	const prefix = Math.min(a.prefix, b.prefix);
	return networkOf(a.base, prefix) === networkOf(b.base, prefix);
}

function problem(message: string): AddressingCheck {
	return { ok: false, message };
}

export function checkAddressing(
	subnet: string,
	gateway: string,
	networks: { name: string; subnet: string }[],
): AddressingCheck | null {
	const wanted = subnet.trim();
	const via = gateway.trim();
	if (!wanted) return via ? problem("A gateway needs a subnet.") : null;
	if (wanted.includes(":")) return null;

	const range = parseRange(wanted);
	if (!range) return problem(INVALID_SUBNET);

	const taken = networks.find((network) => {
		const other = parseRange(network.subnet ?? "");
		return !!other && overlaps(range, other);
	});
	if (taken) return problem(`Subnet overlaps ${taken.name} (${taken.subnet}).`);

	const count = `${networks.length} network${networks.length === 1 ? "" : "s"}`;
	const clear = `doesn't overlap the ${count} on this host.`;
	if (!via) return { ok: true, message: `The subnet ${clear}` };

	const address = parseAddress(via);
	if (address === null) return problem("Gateway must be an IPv4 address.");
	if (networkOf(address, range.prefix) !== networkOf(range.base, range.prefix)) {
		return problem(`Gateway ${via} is outside ${wanted}.`);
	}
	return { ok: true, message: `Gateway is inside the subnet, and the subnet ${clear}` };
}
