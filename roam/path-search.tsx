import { IconButton, Search } from "@earendil-works/elanor-react";
import { CloseIcon } from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
import { browserCopy } from "./browser-copy.ts";
import { useLanguage } from "./locale.tsx";

// Pi's SearchField uses this Elanor control with a 200-character query limit.
// Resource keys can be 230 characters; Godot node paths can be longer still.
// Never silently drop the part of a pasted path that disambiguates the result.
export function PathSearch({
	label,
	value,
	onChange,
	asset = false,
	onDown,
}: {
	label: string;
	value: string;
	onChange: (next: string) => void;
	asset?: boolean;
	onDown?: () => void;
}) {
	const t = browserCopy[useLanguage()];
	const input = useRef<HTMLInputElement>(null);
	function clear() {
		onChange("");
		input.current?.focus();
	}
	return (
		<Search
			ref={input}
			type="search"
			aria-label={label}
			placeholder={label}
			value={value}
			onValueChange={onChange}
			data-testid={asset ? "asset-search" : undefined}
			autoComplete="off"
			spellCheck={false}
			maxLength={asset ? 230 : undefined}
			onKeyDown={(e) => {
				if (e.nativeEvent.isComposing) return;
				if (value && e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					clear();
				} else if (onDown && e.key === "ArrowDown") {
					e.preventDefault();
					onDown();
				}
			}}
			endAdornment={
				value ? (
					<IconButton aria-label={t.clearSearch} onClick={clear}>
						<CloseIcon />
					</IconButton>
				) : undefined
			}
		/>
	);
}
