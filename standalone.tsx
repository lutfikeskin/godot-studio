import { createRoot } from "react-dom/client";
import { Studio } from "./roam/studio.tsx";

const target = document.getElementById("studio");
if (target) {
	target.style.height = "100dvh";
	createRoot(target).render(<Studio frameUrl="./frame.html" />);
}
