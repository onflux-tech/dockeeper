export interface QueryProgress {
	isPending?: boolean;
	isFetched?: boolean;
	isError?: boolean;
}

export function isFirstLoad(query: QueryProgress): boolean {
	return Boolean(query.isPending) && !query.isFetched;
}

export function hasFailed(query: QueryProgress): boolean {
	return Boolean(query.isError) || (Boolean(query.isPending) && Boolean(query.isFetched));
}

export function failedEmpty(query: QueryProgress & { data?: unknown }): boolean {
	return query.data === undefined && hasFailed(query);
}
