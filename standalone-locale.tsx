import { type ReactNode, useLayoutEffect, useSyncExternalStore } from "react";
import { studioLanguage } from "./roam/language.ts";
import { StudioLocale } from "./roam/locale.tsx";

function subscribe(notify: () => void) {
	window.addEventListener("languagechange", notify);
	return () => window.removeEventListener("languagechange", notify);
}
function device() {
	return studioLanguage(undefined, navigator.languages?.length ? navigator.languages : [navigator.language]);
}

// Only the host-free pages own the document language.
export function StandaloneLocale({ children }: { children: ReactNode }) {
	const lang = useSyncExternalStore(subscribe, device);
	useLayoutEffect(() => {
		document.documentElement.lang = lang;
	}, [lang]);
	return <StudioLocale value={lang}>{children}</StudioLocale>;
}
