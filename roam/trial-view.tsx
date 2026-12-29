import { Stack } from "@earendil-works/elanor-react";
import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type EvidenceCopy, evidenceCopy } from "./evidence-copy.ts";
import type { PictureResult } from "./frame-access.ts";
import { localizeIssue } from "./issues.ts";
import { useLanguage } from "./locale.tsx";
import { PictureStrip } from "./picture-view.tsx";
import s from "./studio.module.css";
import type { Preview } from "./studio.tsx";
import { assess, type Observation, type Step } from "./test-plan.ts";
import { isGodotError, type Trial, validRgb } from "./trial.ts";

const compare = { eq: "=", lte: "≤", gte: "≥" };
function instruction(step: Step, t: EvidenceCopy) {
	switch (step.op) {
		case "wait":
			return t.wait(step.ms);
		case "press":
			return `${step.key} · ${step.ms} ms`;
		case "click":
			return t.click(step.x, step.y);
		case "drive":
		case "check": {
			const operator = step.cmp === "contains" ? t.contains : compare[step.cmp];
			const condition = `${step.path} · ${step.property} ${operator} ${JSON.stringify(step.value)}`;
			return step.op === "drive" ? t.drive(step.keys.join(" + "), condition, step.ms) : condition;
		}
	}
}

export function Evidence({
	test,
	previous = false,
	load,
}: {
	test: Trial;
	previous?: boolean;
	load?: (id: string, index: number) => Promise<PictureResult | undefined>;
}) {
	const lang = useLanguage();
	const t = evidenceCopy[lang];
	const playtest = test.steps.some((step) => step.op === "press" || step.op === "click" || step.op === "drive");
	return (
		<details className={s.evidence} data-trial-state={test.state}>
			<summary>
				{previous ? `${t.previous} · ` : ""}
				{playtest ? t.playtest : t.stateCheck} · {t.titles[test.state]} · {test.observations.length}/
				{test.steps.length}
			</summary>
			<small data-selectable="">
				{test.scene} · {t.revision(test.revision.slice(0, 8))} · {t.stepCount(test.steps.length)}
			</small>
			{test.pictures?.length ? (
				load ? (
					<PictureStrip test={test} load={(index) => load(test.id, index)} />
				) : (
					<small data-selectable="">{t.captured(test.pictures.length)}</small>
				)
			) : null}
			<ol data-selectable="">
				{test.steps.map((step, i) => {
					const seen = test.observations[i];
					return (
						<li key={`${test.id}:${i}`}>
							{instruction(step, t)}
							{seen && (
								<div>
									{seen.elapsed} ms
									{step.op === "drive" && ` · ${t.before(JSON.stringify(seen.before))}`}
									{(step.op === "drive" || step.op === "check") &&
										` · ${t.observed(JSON.stringify(seen.actual))}`}
								</div>
							)}
						</li>
					);
				})}
			</ol>
			{test.error && <pre data-selectable="">{localizeIssue(test.error, lang)}</pre>}
			<small data-selectable="">{t.warning}</small>
		</details>
	);
}

// A separate iframe; never borrow the running game, its input or its port.
export function TrialRunner({
	job,
	viewport,
	begin,
	complete,
}: {
	job: Trial;
	viewport: { width: number; height: number };
	begin: () => Promise<Preview | undefined>;
	complete: (token: string, observations: string, error: string, captures?: string[]) => Promise<void>;
}) {
	const t = evidenceCopy[useLanguage()];
	const frame = useRef<HTMLIFrameElement>(null);
	const container = useRef<HTMLDivElement>(null);
	// A picture should preserve the game aspect ratio, not that of the narrow
	// side panel. Render at a bounded logical resolution and scale the iframe.
	const [factor, setFactor] = useState(0.4);
	const ratio = Math.min(
		1,
		640 / Math.max(viewport.width, viewport.height),
		Math.sqrt(230400 / (viewport.width * viewport.height)),
	);
	const width = Math.max(1, Math.floor(viewport.width * ratio)),
		height = Math.max(1, Math.floor(viewport.height * ratio));
	const visual = !!job.frames;
	useEffect(() => {
		// Keep the currently running, cross-origin iframe in view. Chromium
		// suspends animation frames when it is clipped by scrolled history.
		const strip = container.current?.parentElement;
		if (strip) {
			strip.scrollTop = 0;
			// A quote or a script preview may also have scrolled the entire test
			// strip out of the outer tools area. Reveal it without moving focus.
			strip.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
		}
		if (!visual || !container.current) return;
		const observer = new ResizeObserver(([entry]) =>
			setFactor(Math.min(1, entry.contentRect.width / width, 210 / height)),
		);
		observer.observe(container.current);
		return () => observer.disconnect();
	}, [visual, width, height]);
	const [url, load] = useState("");
	const [progress, show] = useState<Step>();
	const [error, fail] = useState<keyof EvidenceCopy["errors"]>();
	const launch = useEffectEvent(begin),
		send = useEffectEvent(complete);
	const [test] = useState(job);
	useEffect(() => {
		let dead = false,
			stopped = false,
			started = false,
			ready = false,
			ending = false;
		let mix = false,
			wasm: ArrayBuffer | undefined,
			zip: Uint8Array<ArrayBuffer> | undefined,
			secret = "";
		let channel: MessagePort | undefined, settle: ReturnType<typeof setTimeout> | undefined;
		const run = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
		const observations: Observation[] = [];
		const captures: Array<{ index: number; width: number; height: number; rgb: string }> = [];
		const diagnostics: string[] = [];
		const abort = new AbortController();
		// Keep report reasons and raw diagnostics independent of the UI language.
		function stop(error = "") {
			if (dead || stopped) return;
			stopped = true;
			if (settle) clearTimeout(settle);
			channel?.close();
			abort.abort();
			load("");
			const reason = diagnostics.length ? `${error} ${diagnostics.join(" ")}`.trim() : error;
			if (secret)
				void send(
					secret,
					JSON.stringify(observations),
					reason.slice(0, 1450),
					test.frames && !reason ? captures.map((c) => JSON.stringify(c)) : undefined,
				).catch(() => {
					if (!dead) fail("delivery");
				});
			else fail("request");
		}
		function end() {
			if (ending) return;
			ending = true;
			settle = setTimeout(() => stop(), 180);
		}
		function receive({ data }: MessageEvent) {
			if (stopped || dead || data?.channel !== "studio.1") return;
			if (data.type === "diagnostic" && typeof data.message === "string") {
				if (diagnostics.length || isGodotError(data.message)) {
					if (diagnostics.length < 6) diagnostics.push(data.message.slice(0, 500));
					end();
				}
				return;
			}
			if (data.type === "failure") return stop(String(data.message).slice(0, 350));
			if (ending || data.run !== run) return;
			if (data.type === "error") return stop(String(data.message).slice(0, 350));
			if (data.type === "ready" && !ready) {
				ready = true;
				show(test.steps[0]);
				channel?.postMessage({
					channel: "host.1",
					op: "start",
					run,
					steps: test.steps,
					...(test.frames ? { frames: test.frames } : {}),
				});
				return;
			}
			if (!ready) return;
			if (data.type === "capture") {
				const { index, width, height, rgb } = data;
				if (
					!test.frames ||
					test.frames[captures.length] !== index ||
					index !== observations.length ||
					test.steps[index]?.op !== "check" ||
					!validRgb(width, height, rgb)
				)
					return stop("Geçersiz veya beklenmeyen oyun görüntüsü.");
				captures.push({ index, width, height, rgb });
				return;
			}
			if (data.type === "step") {
				const { index, elapsed } = data;
				if (test.frames?.[captures.length] === index) return stop("İstenen oyun görüntüsü alınamadı.");
				const sample = {
					index,
					elapsed,
					...(Object.hasOwn(data, "before") ? { before: data.before } : {}),
					...(Object.hasOwn(data, "actual") ? { actual: data.actual } : {}),
				};
				try {
					const result = assess(test.steps, [...observations, sample]);
					observations.push(sample);
					if (result === "failed") end();
					else if (test.steps[observations.length]) show(test.steps[observations.length]);
				} catch {
					stop("Geçersiz test gözlemi.");
				}
			} else if (data.type === "done") end();
		}
		function listen(e: MessageEvent) {
			if (
				dead ||
				stopped ||
				!frame.current ||
				e.source !== frame.current.contentWindow ||
				e.origin !== "null" ||
				e.data?.channel !== "studio.port" ||
				!e.ports[0] ||
				channel ||
				!wasm ||
				!zip
			)
				return;
			channel = e.ports[0];
			channel.onmessage = receive;
			channel.postMessage({ op: "load", trial: true, mix, token: run, wasm, zip: zip.buffer }, [wasm, zip.buffer]);
			wasm = undefined;
			zip = undefined;
		}
		function hidden() {
			if (document.hidden && secret) stop("Test sekmesi arka plana alındı.");
		}
		async function start() {
			if (dead || started) return;
			started = true;
			const result = await launch();
			if (dead || !result) return;
			secret = result.token;
			mix = result.mix === true;
			if (document.hidden || stopped) return stop("Test için Studio görünür olmalı.");
			const response = await fetch(result.wasm, {
				signal: abort.signal,
				cache: "no-store",
				referrerPolicy: "no-referrer",
			});
			if (!response.ok) throw Error();
			wasm = await response.arrayBuffer();
			if (dead || stopped) return;
			zip = Uint8Array.from(atob(result.zip), (c) => c.charCodeAt(0));
			load(result.url);
		}
		const timer = setTimeout(() => stop("Test zaman aşımı."), 42000);
		window.addEventListener("message", listen);
		document.addEventListener("visibilitychange", hidden);
		queueMicrotask(() => void start().catch(() => stop("Test başlatılamadı.")));
		return () => {
			dead = true;
			abort.abort();
			channel?.close();
			clearTimeout(timer);
			if (settle) clearTimeout(settle);
			window.removeEventListener("message", listen);
			document.removeEventListener("visibilitychange", hidden);
		};
	}, [test]);
	return (
		<div className={s.testing} data-testid="live-test" ref={container}>
			<div style={visual ? { height: height * factor, overflow: "hidden" } : undefined}>
				{url && (
					<iframe
						title={t.runnerTitle}
						style={
							visual
								? { width, height, maxWidth: "none", transformOrigin: "0 0", transform: `scale(${factor})` }
								: undefined
						}
						sandbox="allow-scripts"
						src={url}
						referrerPolicy="no-referrer"
						ref={frame}
						tabIndex={-1}
					/>
				)}
			</div>
			{error ? (
				<ErrorLine text={t.errors[error]} />
			) : (
				<Stack direction="row" align="center" gap="xSmall" role="status">
					<WorkingMark working />
					<small data-selectable="">{progress ? instruction(progress, t) : t.preparing}</small>
				</Stack>
			)}
		</div>
	);
}
