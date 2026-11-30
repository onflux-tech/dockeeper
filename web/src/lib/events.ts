export function eventTypeLabel(eventType: string): string {
	return eventType.replace(".", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
