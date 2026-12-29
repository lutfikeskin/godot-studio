import { hash } from "./transaction.ts";
import type { Trial } from "./trial.ts";
import type { Bundle } from "./workbench.ts";

// Never supplied by a tool or game packet. The server derives this map
// while packaging the actual in-memory ZIP for this specific test.
export type AutoPack = {
	token: string;
	job: string;
	sources: ReadonlyMap<string, string>;
};

export function autoCheck(
	pack: AutoPack | undefined,
	token: string,
	job: Trial | undefined,
	revision: string,
	patch: Bundle,
) {
	if (
		!pack ||
		!token ||
		pack.token !== token ||
		!job ||
		pack.job !== job.id ||
		job.revision !== revision ||
		job.state !== "passed" ||
		job.scene !== patch.scene
	)
		return "Auto needs a fresh passing playtest of project.scene on this exact revision after permission was given.";
	const input = job.steps.findIndex((step) => step.op === "click" || step.op === "press" || step.op === "drive");
	if (input < 0 || !job.steps.some((step, i) => i > input && step.op === "check"))
		return "Use a real player input and check its outcome before Auto.";
	if (!patch.changes.length || patch.changes.some((c) => pack.sources.get(c.key) !== hash(c.after)))
		return "Auto requires every changed file in the tested scene pack. Ask for Review instead of changing dependencies to qualify.";
}
