import { randomUUID } from "node:crypto";
import type { PlayRequest } from "./frame-access.ts";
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
	let timer: ReturnType<typeof setTimeout> | undefined;
	let wake: (() => void) | undefined;
	function busy() {
		return latest?.state === "running" || latest?.state === "queued";
	}
	function update() {
		if (!busy()) {
			if (timer) clearTimeout(timer);
			token = "";
			wake?.();
		}
		notify({ remaining, enabled, latest, history, stale });
	}
	function timeout() {
		if (!busy() || !latest) return;
		latest = { ...latest, state: "timeout", error: "No complete Godot report within the time limit." };
		update();
	}
	function cancel() {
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
		const id = randomUUID();
		if (latest) history = [latest, ...history].slice(0, 2);
		stale = false;
		latest = { id, scene, revision: request.revision, steps, state: "queued", observations: [] };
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
	function complete(id: string, secret: string, body: string, error: string) {
		if (!valid(id, secret) || !latest) return false;
		try {
			if (body.length > 24000 || error.length > 1500) throw Error();
			const observations = JSON.parse(body);
			const result = assess(latest.steps, observations);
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
		start,
		busy,
		begin,
		complete,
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
		info: () => ({ enabled, remaining, latestId: latest?.id, stale }),
	};
}
