import { ApiRequestError, getAccessToken } from "@/lib/api";

export async function dkRequest<T>(
	url: string,
	{ method, body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
	const token = getAccessToken();
	const res = await fetch(url, {
		method: method ?? "GET",
		headers: {
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
			...(token ? { Authorization: token } : {}),
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		signal,
	});
	if (!res.ok) {
		const data = await res.json().catch(() => ({ error: res.statusText }));
		throw new ApiRequestError(data.error || res.statusText, res.status);
	}
	return res.json();
}
