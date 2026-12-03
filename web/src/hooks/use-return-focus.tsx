import { useRef } from "react";
import { OpenerProbe } from "@/components/opener-probe";

export function useReturnFocus() {
	const openersRef = useRef<Element[]>([]);
	const onCloseAutoFocus = (event: Event) => {
		if (document.activeElement?.closest("[role=dialog],[role=alertdialog]")) {
			event.preventDefault();
			return;
		}
		const target =
			openersRef.current.find(
				(element): element is HTMLElement =>
					element instanceof HTMLElement && element.isConnected && !element.matches(":disabled"),
			) ?? document.querySelector<HTMLElement>("main[tabindex]");
		if (!target || target === document.body) return;
		event.preventDefault();
		target.focus({ preventScroll: true });
	};
	return { probe: <OpenerProbe openersRef={openersRef} />, onCloseAutoFocus };
}
