// No Pi page exists in the standalone Web build or the native renderer lab.
// Provide only the page controls they need. This does not enter the plugin.

import "@earendil-works/design-tokens/pi.css";
import "@earendil-works/elanor-react/elanor.min.css";
import "./standalone.css";

export { ArrowDownwardIcon } from "@earendil-works/elanor-icons-react/arrow-downward";
export { ArrowUpwardIcon } from "@earendil-works/elanor-icons-react/arrow-upward";
export { ChevronLeftIcon } from "@earendil-works/elanor-icons-react/chevron-left";
export { ChevronRightIcon } from "@earendil-works/elanor-icons-react/chevron-right";
export { CloseIcon } from "@earendil-works/elanor-icons-react/close";
export { CompressIcon } from "@earendil-works/elanor-icons-react/compress";
export { DockToRightIcon } from "@earendil-works/elanor-icons-react/dock-to-right";
export { ExpandLessIcon } from "@earendil-works/elanor-icons-react/expand-less";
export { ExpandMoreIcon } from "@earendil-works/elanor-icons-react/expand-more";
export { FolderOpenIcon } from "@earendil-works/elanor-icons-react/folder-open";
export { HomeIcon } from "@earendil-works/elanor-icons-react/home";
export { LayersIcon } from "@earendil-works/elanor-icons-react/layers";
export { OpenInNewIcon } from "@earendil-works/elanor-icons-react/open-in-new";
export { RestartAltIcon } from "@earendil-works/elanor-icons-react/restart-alt";
export { UndoIcon } from "@earendil-works/elanor-icons-react/undo";
export function ErrorLine({ text }: { text?: string }) {
	return text ? <p role="alert">{text}</p> : null;
}
export function WorkingMark() {
	return null;
}
