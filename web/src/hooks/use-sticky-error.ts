import { useState } from "react";

export function useStickyError(
	query: { error?: unknown; data?: unknown },
	key: string,
): Error | null {
	const [last, setLast] = useState<{ key: string; error: Error } | null>(null);
	const current = (query.error as Error | null | undefined) ?? null;
	if (current && (last?.error !== current || last.key !== key)) setLast({ key, error: current });
	if (current) return current;
	return query.data === undefined && last?.key === key ? last.error : null;
}
