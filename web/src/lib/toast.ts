import { toast, type ExternalToast } from "sonner";

export const STICKY: ExternalToast = { duration: Number.POSITIVE_INFINITY, closeButton: true };

export const UNDO_DURATION = 10_000;

export function failToast(message: string, options?: ExternalToast) {
	toast.error(message, { ...STICKY, ...options });
}

export function leaveToast(then: () => void) {
	(document.activeElement as HTMLElement | null)?.blur();
	then();
}
