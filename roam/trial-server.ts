import { randomUUID } from "node:crypto";
import type { PictureResult, PlayRequest } from "./frame-access.ts";
import { type EncodedPicture, encodePictures } from "./pictures.ts";
import { assess, parsePlan } from "./test-plan.ts";
import type { Testing, Trial } from "./trial.ts";
import type { workbench } from "./workbench.ts";

type Workshop = ReturnType<typeof workbench>;
// One active test per project lease. The secret completion token exists
// only in the owner frame RPC, never in the agent report or the project.
export function trials(until: number, notify: (state: Testing) => void, now: () => number = Date.now) {
	let remaining = 0,
		enabled = false,
		deadline = 0,
		token = "";
	let latest: Trial | undefined;
	let history: Trial[] = [];
	let stale = false;
	let visualAccess = false;
	let pending: EncodedPicture[] = [];
	// Pixels never enter the reactive trial stream, submission or JSON report.
	const images = new Map<string, EncodedPicture[]>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let wake: (() => void) | undefined;
	function busy() {
		return latest?.state === "running" || latest?.state === "queued";
	}
	function update() {
		if (!busy()) {
			if (timer) clearTimeout(timer);
			token = "";
			pending = [];
			wake?.();
		}
		notify({ remaining, enabled, latest, history, stale, visuals: visualAccess });
	}
	function timeout() {
		if (!busy() || !latest) return;
		latest = { ...latest, state: "timeout", error: "No complete Godot report within the time limit." };
		update();
	}
	function forgetPictures() {
		visualAccess = false;
		images.clear();
		if (latest) latest = { ...latest, pictures: undefined };
		history = history.map((t) => ({ ...t, pictures: undefined }));
	}
	function visuals(on: boolean) {
		if (!enabled || now() >= until) return false;
		if (on) {
			if (!remaining || busy()) return false;
			visualAccess = true;
		} else {
			forgetPictures();
			if (latest?.frames && busy()) latest = { ...latest, state: "error", error: "Frame sharing was revoked." };
		}
		update();
		return true;
	}
	function picture(id: string, index: number): PictureResult {
		if (enabled && visualAccess && now() < until) {
			const job = latest?.id === id ? latest : history.find((t) => t.id === id);
			const shot = images.get(id)?.find((f) => f.index === index);
			if (job && shot) return { available: true, id, revision: job.revision, ...shot };
		}
		return { available: false };
	}
	function cancel() {
		forgetPictures();
		enabled = false;
		remaining = 0;
		latest = undefined;
		history = [];
		stale = false;
		update();
	}
	function permit(on: boolean) {
		if (!on) {
			cancel();
			return true;
		}
		if (busy() || remaining > 0 || now() >= until) return false;
		forgetPictures();
		enabled = true;
		remaining = 3;
		update();
		return true;
	}
	function start(w: Workshop, request: PlayRequest) {
		if (!enabled || !remaining || now() >= until)
			return { error: "Explicit playtest permission required. Ask the owner." };
		if (busy()) return { error: "Wait for the current test." };
		const scene = request.scene ?? w.main;
		if (!w.hasScene(scene) || w.revision() !== request.revision) return { error: "Stale revision or unknown scene." };
		const issue = w.uidIssue();
		if (issue) return { error: issue };
		let steps: ReturnType<typeof parsePlan>;
		try {
			steps = parsePlan(request.plan);
		} catch (e) {
			return { error: e instanceof Error ? e.message.slice(0, 250) : "Invalid plan." };
		}
		const frames = request.frames;
		if (frames !== undefined) {
			if (!visualAccess) return { error: "Separate game-frame sharing permission required." };
			if (
				!Array.isArray(frames) ||
				!frames.length ||
				frames.length > 3 ||
				frames.some(
					(index, i) =>
						!Number.isInteger(index) || steps[index]?.op !== "check" || (i > 0 && index <= frames[i - 1]),
				)
			)
				return { error: "Request 1–3 distinct check indices, zero-based, in increasing order." };
		}
		const id = randomUUID();
		if (latest) {
			if (history[1]) images.delete(history[1].id);
			history = [latest, ...history].slice(0, 2);
		}
		stale = false;
		latest = {
			id,
			scene,
			revision: request.revision,
			steps,
			...(frames ? { frames: [...frames] } : {}),
			state: "queued",
			observations: [],
		};
		deadline = Math.min(now() + 45000, until);
		timer = setTimeout(timeout, Math.max(1, deadline - now()));
		remaining--;
		update();
		return { id, remaining, revision: latest.revision, state: latest.state };
	}
	function current(id: string) {
		if (now() >= deadline) timeout();
		return enabled && now() < until && latest?.id === id ? latest : undefined;
	}
	function begin(id: string) {
		const job = current(id);
		if (job?.state !== "queued") return;
		token = randomUUID();
		latest = { ...job, state: "running" };
		update();
		return { job, token };
	}
	function valid(id: string, secret: string) {
		return !!secret && current(id)?.state === "running" && secret === token;
	}
	// Keep each request below the 1 MiB Pi WebSocket frame ceiling.
	// Uncommitted images are not accessible before the report is verified.
	function upload(id: string, secret: string, capture: string) {
		if (!valid(id, secret) || !latest || !visualAccess || !latest.frames) return false;
		try {
			const next = latest.frames[pending.length];
			if (next === undefined || capture.length > 922000) throw Error();
			const [shot] = encodePictures(`[${capture}]`, [next]);
			if (!valid(id, secret)) return false;
			pending.push(shot);
			return true;
		} catch {
			latest = { ...latest, state: "error", error: "Invalid playtest picture." };
			update();
			return false;
		}
	}
	function complete(id: string, secret: string, body: string, error: string) {
		if (!valid(id, secret) || !latest) return false;
		try {
			// A route can contain 23 pairs of escaped 300-character
			// samples plus the final check; the request and report stay bounded.
			if (body.length > 32000 || error.length > 1500) throw Error();
			const observations = JSON.parse(body);
			const result = assess(latest.steps, observations);
			const expected = latest.frames?.filter((i) => i < observations.length) ?? [];
			if (!error && result !== "incomplete") {
				const pictures = pending;
				if (
					expected.length !== pictures.length ||
					pictures.some((p, i) => !visualAccess || p.index !== expected[i])
				)
					throw Error();
				if (pictures.length) {
					images.set(id, pictures);
					latest = {
						...latest,
						pictures: pictures.map(({ index, width, height, sha256 }) => ({ index, width, height, sha256 })),
					};
				}
			}
			const detail = error.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").trim();
			if (error || result === "incomplete")
				latest = { ...latest, observations, state: "error", error: detail || "Incomplete test." };
			else latest = { ...latest, observations, state: result };
		} catch {
			latest = { ...latest, state: "error", error: "Malformed test evidence." };
		}
		update();
		return true;
	}
	async function wait(id: string) {
		if (!current(id) || !busy() || wake) return;
		await new Promise<void>((resolve) => {
			const timer = setTimeout(finish, 4000);
			function finish() {
				clearTimeout(timer);
				wake = undefined;
				resolve();
			}
			wake = finish;
		});
	}
	function evidence(revision: string) {
		if (!enabled || now() >= until || busy() || latest?.revision !== revision) return;
		return JSON.stringify(latest);
	}
	return {
		permit,
		visuals,
		picture,
		start,
		busy,
		begin,
		complete,
		upload,
		valid,
		wait,
		current,
		cancel,
		evidence,
		changed() {
			if (latest) {
				stale = true;
				update();
			}
		},
		info: () => ({ enabled, remaining, visuals: visualAccess, latestId: latest?.id, stale }),
	};
}
