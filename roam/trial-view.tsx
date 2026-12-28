import { useEffect, useEffectEvent, useRef, useState } from "react";
import s from "./studio.module.css";
import type { Preview } from "./studio.tsx";
import { assess, type Observation, type Step } from "./test-plan.ts";
import { isGodotError, type Trial } from "./trial.ts";

const titles: Record<Trial["state"], string> = {
	queued: "Sırada",
	running: "Çalışıyor",
	passed: "Geçti",
	failed: "Beklenti karşılanmadı",
	error: "Motor veya test hatası",
	timeout: "Süre doldu",
};
const compare = { eq: "=", lte: "≤", gte: "≥", contains: "içerir" };
function instruction(step: Step) {
	switch (step.op) {
		case "wait":
			return `Bekle · ${step.ms} ms`;
		case "press":
			return `${step.key} · ${step.ms} ms`;
		case "click":
			return `Tıkla · ${step.x}, ${step.y}`;
		case "check":
			return `${step.path} · ${step.property} ${compare[step.cmp]} ${JSON.stringify(step.value)}`;
	}
}
export function Evidence({ test, previous = false }: { test: Trial; previous?: boolean }) {
	return (
		<details className={s.evidence} data-trial-state={test.state}>
			<summary>
				{previous ? "Önceki · " : ""}
				{test.steps.some((step) => step.op === "press" || step.op === "click") ? "Oyun testi" : "Durum kontrolü"} ·{" "}
				{titles[test.state]} · {test.observations.length}/{test.steps.length}
			</summary>
			<small>
				{test.scene} · sürüm {test.revision.slice(0, 8)} · {test.steps.length} adım
			</small>
			<ol>
				{test.steps.map((step, i) => {
					const seen = test.observations[i];
					return (
						<li key={`${test.id}:${instruction(step)}:${i}`}>
							{instruction(step)}
							{seen && (
								<div>
									{seen.elapsed} ms{step.op === "check" && ` · Gözlenen: ${JSON.stringify(seen.actual)}`}
								</div>
							)}
						</li>
					);
				})}
			</ol>
			{test.error && <pre>{test.error}</pre>}
			<small>Yalnız bu testin gözlemleri. Oyun kodu ve çıktıları güvenilir olmayabilir.</small>
		</details>
	);
}

// A separate iframe; never borrow the running game, its input or its port.
export function TrialRunner({
	job,
	begin,
	complete,
}: {
	job: Trial;
	begin: () => Promise<Preview | undefined>;
	complete: (token: string, observations: string, error: string) => Promise<void>;
}) {
	const frame = useRef<HTMLIFrameElement>(null);
	const [url, load] = useState("");
	const [progress, show] = useState("Godot hazırlanıyor…");
	const launch = useEffectEvent(begin),
		send = useEffectEvent(complete);
	const [test] = useState(job);
	useEffect(() => {
		let dead = false,
			stopped = false,
			started = false,
			ready = false,
			ending = false;
		let wasm: ArrayBuffer | undefined,
			zip: Uint8Array<ArrayBuffer> | undefined,
			secret = "";
		let channel: MessagePort | undefined, settle: ReturnType<typeof setTimeout> | undefined;
		const run = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
		const observations: Observation[] = [];
		const diagnostics: string[] = [];
		const abort = new AbortController();
		function stop(error = "") {
			if (dead || stopped) return;
			stopped = true;
			if (settle) clearTimeout(settle);
			channel?.close();
			abort.abort();
			load("");
			const reason = diagnostics.length ? `${error} ${diagnostics.join(" ")}`.trim() : error;
			if (secret)
				void send(secret, JSON.stringify(observations), reason.slice(0, 1450)).catch(() => {
					if (!dead) show("Sonuç iletilemedi.");
				});
			else show("Test isteği alınamadı.");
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
				show(instruction(test.steps[0]));
				channel?.postMessage({ channel: "host.1", op: "start", run, steps: test.steps });
				return;
			}
			if (!ready) return;
			if (data.type === "step") {
				const { index, elapsed } = data;
				const sample = { index, elapsed, ...(Object.hasOwn(data, "actual") ? { actual: data.actual } : {}) };
				try {
					const result = assess(test.steps, [...observations, sample]);
					observations.push(sample);
					if (result === "failed") end();
					else if (test.steps[observations.length]) show(instruction(test.steps[observations.length]));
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
			channel.postMessage({ op: "load", trial: true, token: run, wasm, zip: zip.buffer }, [wasm, zip.buffer]);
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
		<div className={s.testing} data-testid="live-test">
			{url && (
				<iframe
					title="Godot oyun testi"
					sandbox="allow-scripts"
					src={url}
					referrerPolicy="no-referrer"
					ref={frame}
					tabIndex={-1}
				/>
			)}
			<small>{progress}</small>
		</div>
	);
}
