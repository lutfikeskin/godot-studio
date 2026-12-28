import { createContext, useContext } from "react";
import type { Language } from "./language.ts";

// The value belongs to this view, not to the worker, server or game.
export const StudioLocale = createContext<Language>("en");
export function useLanguage() {
	return useContext(StudioLocale);
}
