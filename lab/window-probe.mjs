import { runFixture } from "./runtime.mjs";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
for (const embedded of [false, true]) {
	await runFixture({ embedded, forward: process.argv.includes("--forward"), fps: 0 }, async (lab) => {
		console.log("ready", { embedded, ...lab.info });
		lab.send({ op: "select", id: "Beacon" });
		await wait(2300);
		assert.equal(lab.scene.selected, "Beacon");
		assert.ok(lab.metrics.length);
		console.log("inspect ok", lab.metrics);
	});
}
