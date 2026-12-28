// Pick only a Studio UI language. Never change the Pi preference or the
// running game's locale. A resolved host choice outranks the device list.
export type Language = "en" | "tr";

export function studioLanguage(host?: string, preferred: readonly string[] = []): Language {
	for (const tag of host ? [host] : preferred) {
		try {
			const language = new Intl.Locale(tag).language;
			if (language === "en" || language === "tr") return language;
		} catch {
			// Skip malformed platform tags rather than failing to open a project.
		}
	}
	return "en";
}
