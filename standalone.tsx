import { createRoot } from "react-dom/client";
import { Studio } from "./roam/studio.tsx";
import { StandaloneLocale } from "./standalone-locale.tsx";

const target = document.getElementById("studio");
if (target) {
	target.style.height = "100dvh";
	createRoot(target).render(
		<StandaloneLocale>
			<Studio frameUrl="./frame.html" />
		</StandaloneLocale>,
	);
}
