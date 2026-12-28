import { StandaloneLocale } from "../standalone-locale.tsx";
import { createRoot } from "react-dom/client";
import { Studio } from "../roam/studio.tsx";

const root = document.getElementById("studio");
if (root) {
	root.style.height = "100dvh";
	const method = document.documentElement.dataset.method === "forward_plus" ? "Forward+ / Vulkan" : "GL Compatibility";
	createRoot(root).render(
		<StandaloneLocale>
			<Studio engineLabel={`Native Godot · ${method} · H.264`} frameUrl="/live.html" />
		</StandaloneLocale>,
	);
}
