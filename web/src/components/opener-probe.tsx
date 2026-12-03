import { useLayoutEffect, useRef, useState, type RefObject } from "react";

const DIALOG = "[role=dialog],[role=alertdialog]";
const openersOfDialog = new WeakMap<Element, Element[]>();
let lastFocused: Element | null = null;

document.addEventListener(
	"focusin",
	(event) => {
		lastFocused = event.target as Element;
	},
	true,
);

function openerOf(element: Element | null): Element | null {
	const menu = element?.closest("[role=menu]");
	const triggerID = menu?.getAttribute("aria-labelledby");
	return (triggerID && document.getElementById(triggerID)) || element;
}

function candidatesFrom(active: Element | null): Element[] {
	const opener = openerOf(active && active !== document.body ? active : lastFocused);
	if (!opener || opener.closest("[data-sonner-toaster]")) return [];
	const dialog = opener.closest(DIALOG);
	return [opener, ...((dialog && openersOfDialog.get(dialog)) ?? [])];
}

export function OpenerProbe({ openersRef }: { openersRef: RefObject<Element[]> }) {
	const [openers] = useState(() => candidatesFrom(document.activeElement));
	const probeRef = useRef<HTMLSpanElement>(null);

	useLayoutEffect(() => {
		openersRef.current = openers;
		const dialog = probeRef.current?.closest<HTMLElement>(DIALOG);
		if (!dialog) return;
		openersOfDialog.set(dialog, openers);
		const keepFocusInside = new MutationObserver(() => {
			const active = document.activeElement;
			if (active === document.body || active?.matches(":disabled")) {
				dialog.focus({ preventScroll: true });
			}
		});
		keepFocusInside.observe(dialog, {
			subtree: true,
			attributes: true,
			attributeFilter: ["disabled"],
		});
		return () => keepFocusInside.disconnect();
	}, [openers, openersRef]);

	return <span ref={probeRef} hidden />;
}
