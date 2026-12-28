import { Button } from "@earendil-works/elanor-react";
import { type MouseEvent, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "./locale.tsx";
import type { PngProposal } from "./png-api.ts";
import { pngCopy } from "./png-copy.ts";
import s from "./png-import.module.css";

// The project machine validates the entire file, including allowed metadata.
// Bind its proposal to the actual fmt and data chunks of the matching upload.
// Only a bounded view of interleaved PCM reaches the waveform and player.
export function checkedWave(data: ArrayBuffer, wave: NonNullable<PngProposal["wave"]>) {
	const { channels, frames, sampleRate, offset } = wave;
	const view = new DataView(data);
	const tag = (at: number) => String.fromCharCode(...new Uint8Array(data, at, 4));
	const u16 = (at: number) => view.getUint16(at, true);
	const u32 = (at: number) => view.getUint32(at, true);
	if (
		tag(0) !== "RIFF" ||
		u32(4) !== data.byteLength - 8 ||
		tag(8) !== "WAVE" ||
		(channels !== 1 && channels !== 2) ||
		sampleRate < 8000 ||
		sampleRate > 48_000 ||
		!Number.isInteger(frames) ||
		frames < 1 ||
		frames > sampleRate * 5
	)
		throw Error();
	const stride = 2 * channels;
	const seen = new Set<string>();
	for (let at = 12; at < data.byteLength; ) {
		const name = tag(at);
		const size = u32(at + 4);
		const start = at + 8;
		at = start + size + (size % 2);
		if (at > data.byteLength || seen.has(name) || (size % 2 && view.getUint8(at - 1) !== 0)) throw Error();
		if (name === "fmt ") {
			if (
				(size !== 16 && !(size === 18 && u16(start + 16) === 0)) ||
				u16(start) !== 1 ||
				u16(start + 2) !== channels ||
				u32(start + 4) !== sampleRate ||
				u32(start + 8) !== sampleRate * stride ||
				u16(start + 12) !== stride ||
				u16(start + 14) !== 16
			)
				throw Error();
		} else if (name === "data") {
			if (!seen.has("fmt ") || start !== offset || size !== frames * stride) throw Error();
		} else if ((name !== "LIST" && name !== "JUNK") || !size || size > 4096) throw Error();
		seen.add(name);
	}
	if (!seen.has("data")) throw Error();
	return { channels, frames, sampleRate, pcm: new DataView(data, offset, frames * stride) };
}

type Wave = ReturnType<typeof checkedWave>;
function sample(wave: Wave, channel: number, frame: number) {
	return wave.pcm.getInt16((frame * wave.channels + channel) * 2, true) / 32768;
}

// One peak envelope per channel so even opposite-polarity stereo stays visible.
function paint(canvas: HTMLCanvasElement, wave: Wave) {
	const context = canvas.getContext("2d");
	if (!context) return false;
	const columns = 72;
	const step = canvas.width / columns;
	const lane = canvas.height / wave.channels;
	context.clearRect(0, 0, canvas.width, canvas.height);
	context.fillStyle = getComputedStyle(canvas).color;
	for (let channel = 0; channel < wave.channels; channel++) {
		const center = (channel + 0.5) * lane;
		for (let i = 0; i < columns; i++) {
			const from = Math.floor((i * wave.frames) / columns);
			const until = Math.max(from + 1, Math.floor(((i + 1) * wave.frames) / columns));
			let peak = 0;
			for (let frame = from; frame < until; frame++) peak = Math.max(peak, Math.abs(sample(wave, channel, frame)));
			const height = Math.max(2, Math.round(peak * lane * 0.45));
			context.fillRect(i * step + 1, center - height, step - 2, 2 * height);
		}
	}
	return true;
}

export function WavPreview({
	wave,
	name,
	ready,
	onPaint,
}: {
	wave: Wave;
	name: string;
	ready: boolean;
	onPaint: (status: "ready" | "failed") => void;
}) {
	const lang = useLanguage();
	const t = pngCopy[lang];
	const canvas = useRef<HTMLCanvasElement>(null);
	const active = useRef<(() => void) | undefined>(undefined);
	const [listening, setListening] = useState<typeof lang>();
	const [failed, setFailed] = useState(false);
	const pressed = useRef<{ pointer?: boolean; space?: boolean }>({});
	const cancel = useCallback(() => {
		pressed.current = {};
		active.current?.();
	}, []);
	useLayoutEffect(() => {
		onPaint(canvas.current && paint(canvas.current, wave) ? "ready" : "failed");
		window.addEventListener("blur", cancel);
		document.addEventListener("visibilitychange", cancel);
		return () => {
			window.removeEventListener("blur", cancel);
			document.removeEventListener("visibilitychange", cancel);
			cancel();
		};
	}, [wave, onPaint, cancel]);
	useLayoutEffect(() => {
		// Pointer clicks and Space activate on release, unlike Enter. A press
		// on Stop must not turn into Listen if playback ends while held.
		pressed.current = {};
		if (listening && listening !== lang) active.current?.();
	}, [lang, listening]);

	function reviewing() {
		return document.hasFocus() && !document.hidden && canvas.current?.closest("dialog")?.open;
	}
	async function listen(event: MouseEvent<HTMLButtonElement>) {
		if (!event.isTrusted) return;
		if (event.detail > 0) {
			if (!pressed.current.pointer) return;
			pressed.current.pointer = false;
		}
		if (listening) return active.current?.();
		if (active.current || event.detail > 1 || !reviewing()) return;
		let context: AudioContext | undefined;
		let source: AudioBufferSourceNode | undefined;
		// Each gesture owns one context. A late resume or ended event must
		// never restart playback or cancel a subsequent gesture.
		function stop() {
			if (active.current !== stop) return;
			active.current = undefined;
			window.clearTimeout(timeout);
			if (source) {
				source.onended = null;
				source.stop();
				source.disconnect();
			}
			void context?.close().catch(() => {});
			setListening(undefined);
		}
		active.current = stop;
		setFailed(false);
		setListening(lang);
		const timeout = window.setTimeout(() => {
			if (active.current !== stop) return;
			stop();
			setFailed(true);
		}, 2000);
		try {
			context = new AudioContext();
			await context.resume();
			if (active.current !== stop) return;
			window.clearTimeout(timeout);
			if (!reviewing()) return stop();
			const buffer = context.createBuffer(wave.channels, wave.frames, wave.sampleRate);
			for (let channel = 0; channel < wave.channels; channel++) {
				const output = buffer.getChannelData(channel);
				for (let frame = 0; frame < wave.frames; frame++) output[frame] = sample(wave, channel, frame) * 0.2;
			}
			const player = context.createBufferSource();
			player.buffer = buffer;
			player.connect(context.destination);
			player.onended = stop;
			player.start();
			source = player;
		} catch {
			if (active.current !== stop) return;
			stop();
			setFailed(true);
		}
	}
	return (
		<div className={s.sound}>
			<canvas
				ref={canvas}
				data-testid="wav-waveform"
				width={432}
				height={192}
				role="img"
				aria-label={`${t.waveform} · ${name}`}
			/>
			<Button
				type="button"
				hierarchy="secondary"
				density="compact"
				data-testid="wav-listen"
				data-wav-stop={listening ? "" : undefined}
				disabled={!ready}
				onPointerDown={(e) => {
					if (e.isTrusted && e.isPrimary && e.button === 0) pressed.current.pointer = true;
				}}
				onPointerCancel={() => {
					pressed.current.pointer = false;
				}}
				onKeyDown={(e) => {
					if (e.isTrusted && e.key === " " && !e.repeat && !e.nativeEvent.isComposing)
						pressed.current.space = true;
				}}
				onKeyUp={(e) => {
					if (e.key !== " ") return;
					if (!pressed.current.space) e.preventDefault();
					pressed.current.space = false;
				}}
				onClick={listen}
				onBlur={cancel}
			>
				{listening ? t.stop : t.listen}
			</Button>
			{failed && <small role="alert">{t.listenFailed}</small>}
		</div>
	);
}
