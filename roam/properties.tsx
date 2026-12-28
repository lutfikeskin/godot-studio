import { Field } from "@earendil-works/elanor-react";
import { useId, useRef, useState } from "react";
import { useLanguage } from "./locale.tsx";
import s from "./properties.module.css";
import { propertiesCopy } from "./properties-copy.ts";
import type { Command, InspectorValues } from "./protocol.ts";
import studio from "./studio.module.css";

type Editable = "rotation" | "scale" | "tint";

function parse(field: Editable, text: string) {
	const raw = text.trim();
	if (field === "tint") return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : undefined;
	// Accept either decimal separator, but never partial numbers, grouping or JS literals.
	if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(raw)) return;
	const value = Number(raw.replace(",", "."));
	if (field === "rotation" ? Math.abs(value) <= 360 : value >= 0.01 && value <= 100) return value;
}

function Entry({
	field,
	index,
	stamp,
	value,
	label,
	apply,
}: {
	field: Editable;
	index: number;
	stamp: number;
	value: number | string;
	label: string;
	apply: (value: number | string) => void;
}) {
	const t = propertiesCopy[useLanguage()];
	const composing = useRef(false);
	const [draft, edit] = useState<{ stamp: number; text: string }>();
	// Don't remount the next axis under Tab focus when the previous edit lands.
	// Bind the whole draft to its first keystroke. A delayed reply for the
	// previous axis must not splice a new value into partially typed text.
	const text = draft?.text;
	const stale = draft !== undefined && draft.stamp !== stamp;
	const parsed = text === undefined ? undefined : parse(field, text);
	const shown = typeof value === "number" ? Number(value.toPrecision(7)) : value.toLowerCase();
	return (
		<Field.Control
			type="text"
			inputMode={field === "tint" ? "text" : "decimal"}
			data-testid={field === "tint" ? "tint-hex" : `${field}-${index}`}
			aria-label={label}
			aria-invalid={stale || (text !== undefined && parsed === undefined)}
			title={t.hints[field]}
			autoComplete="off"
			spellCheck={false}
			value={text ?? String(shown)}
			onValueChange={(text) => edit((old) => ({ stamp: old?.stamp ?? stamp, text }))}
			onCompositionStart={() => {
				composing.current = true;
			}}
			onCompositionEnd={() => {
				composing.current = false;
			}}
			onKeyDown={(e) => {
				if (e.key !== "Enter" && e.key !== "Escape") return;
				if (e.defaultPrevented || composing.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
					return;
				e.preventDefault();
				e.stopPropagation();
				if (e.key === "Escape") edit(undefined);
				else e.currentTarget.blur();
			}}
			onBlur={() => {
				// Show only engine-approved values, even if a refusal keeps the same stamp.
				edit(undefined);
				if (!stale && !composing.current && parsed !== undefined && parsed !== shown && parsed !== value)
					apply(parsed);
				composing.current = false;
			}}
		/>
	);
}

export function Properties({
	id,
	values: { pose, visibility, tint },
	send,
}: {
	id: string;
	values: InspectorValues;
	send: (cmd: Command) => void;
}) {
	const t = propertiesCopy[useLanguage()];
	const note = useId();
	const hidden = visibility?.visible && !visibility.effective;
	const planar = pose?.rotation.length === 1;
	function axes(field: "rotation" | "scale") {
		if (!pose) return;
		return pose[field].map((value, index) => {
			const angle = planar && field === "rotation";
			const axis = "XYZ"[index];
			const caption = angle ? t.angle : planar ? `${t.scaleAxis} ${axis}` : axis;
			return (
				<Field.Root key={angle ? "angle" : axis} data-axis={angle ? "angle" : axis.toLowerCase()}>
					<Field.Label>
						{caption}
						{!planar && <span className={studio.srOnly}> {t[field]}</span>}
					</Field.Label>
					<Entry
						field={field}
						index={index}
						stamp={pose.stamp}
						value={value}
						label={planar ? caption : `${axis} ${t[field]}`}
						apply={(value) => send({ op: "property", id, stamp: pose.stamp, field, index, value })}
					/>
				</Field.Root>
			);
		});
	}
	function setTint(value: string | number) {
		if (!tint || typeof value !== "string" || value === tint.hex.toLowerCase()) return;
		send({ op: "property", id, stamp: tint.stamp, field: "tint", index: 0, value });
	}
	function watchPicker(picker: HTMLInputElement | null) {
		if (!picker || !tint) return;
		// React's onChange also fires for every live picker sample. Only the
		// native change event should commit the color as a single undo step.
		const apply = () => {
			const hex = parse("tint", picker.value);
			picker.value = tint.hex;
			if (hex !== undefined) setTint(hex);
		};
		picker.addEventListener("change", apply);
		return () => picker.removeEventListener("change", apply);
	}
	return (
		<div className={s.properties} key={id}>
			{pose &&
				(planar ? (
					<fieldset className={`${studio.axes} ${s.planar}`}>
						<legend>{t.transform}</legend>
						{axes("rotation")}
						{axes("scale")}
					</fieldset>
				) : (
					(["rotation", "scale"] as const).map((field) => (
						<fieldset key={field} className={studio.axes}>
							<legend>{t[field]}</legend>
							{axes(field)}
						</fieldset>
					))
				))}
			{visibility && (
				<div className={s.visibility}>
					<label>
						<input
							type="checkbox"
							data-testid="visible-toggle"
							aria-describedby={hidden ? note : undefined}
							checked={visibility.visible}
							onChange={(e) =>
								send({
									op: "property",
									id,
									stamp: visibility.stamp,
									field: "visible",
									index: 0,
									value: e.currentTarget.checked,
								})
							}
						/>
						{t.visible}
					</label>
					{hidden && <span id={note}>{t.hidden}</span>}
				</div>
			)}
			{tint && (
				<Field.Root className={`${studio.axes} ${s.tint}`}>
					<Field.Label>{t[tint.kind]}</Field.Label>
					<div className={s.colors}>
						<input
							key={tint.stamp}
							type="color"
							data-testid="tint-picker"
							defaultValue={tint.hex}
							aria-label={t.picker}
							title={t.picker}
							ref={watchPicker}
						/>
						<Entry
							field="tint"
							index={0}
							stamp={tint.stamp}
							value={tint.hex}
							label={t[tint.kind]}
							apply={setTint}
						/>
					</div>
				</Field.Root>
			)}
		</div>
	);
}
