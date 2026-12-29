// Only use gallery images from the isolated Pi browser suite.
// Publishing verifies the bytes, not a second, unreviewed run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const shots = [
	"projects-en",
	"projects",
	"inspect",
	"inspect-dark",
	"changes",
	"review",
	"play",
	"compare",
	"assets",
	"references",
	"png-review",
	"wav-review",
	"obj-review",
	"scene-drop",
	"versions",
	"native",
	"auto",
	"task",
	"route",
];
const staging = ".cache/gallery";
const manifest = join(staging, "captures.json");
const publish = process.argv.slice(2).includes("--publish");
if (!publish) {
	mkdirSync(staging, { recursive: true });
	rmSync(manifest, { force: true });
	for (const name of shots) rmSync(join(staging, name + ".png"), { force: true });
	const result = spawnSync(
		process.execPath,
		[
			"--import",
			"./scripts/test-links.mjs",
			"--import",
			"@earendil-works/pi-roam/v1/testing/register",
			"scripts/project-test.mjs",
		],
		{
			stdio: "inherit",
			windowsHide: true,
			env: {
				...process.env,
				STUDIO_GALLERY: "1",
				STUDIO_VISUALS: "1",
				STUDIO_ORBIT: "1",
				STUDIO_TRIAL: "1",
				ONLY_WORKBENCH: "1",
				STUDIO_REVIEW_FIXES: "",
			},
		},
	);
	assert.equal(result.status, 0, result.error?.message ?? "Gallery scenario failed");
	for (const asset of ["PNG", "WAV", "OBJ", "DROP", "VERSIONS", "NATIVE", "AUTO", "TASK", "ROUTE"]) {
		const run = spawnSync(
			process.execPath,
			[
				"--import",
				"./scripts/test-links.mjs",
				"--import",
				"@earendil-works/pi-roam/v1/testing/register",
				"scripts/project-test.mjs",
				"--" + asset.toLowerCase(),
			],
			{
				stdio: "inherit",
				windowsHide: true,
				env: { ...process.env, STUDIO_GALLERY: "", ["STUDIO_" + asset + "_GALLERY"]: "1", ONLY_WORKBENCH: "" },
			},
		);
		assert.equal(run.status, 0, run.error?.message ?? asset + " gallery scenario failed");
	}
}
const hashes = {};
const images = new Map();
for (const name of shots) {
	const bytes = readFileSync(join(staging, name + ".png"));
	assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
	const w = bytes.readUInt32BE(16),
		h = bytes.readUInt32BE(20);
	assert(
		w >= 500 && h >= (name === "assets" ? 130 : 300) && bytes.length >= 12000,
		name + ": inspect capture before publishing",
	);
	console.log(name, w, h, bytes.length);
	hashes[name] = createHash("sha256").update(bytes).digest("hex");
	images.set(name, bytes);
}
if (publish) {
	assert.deepEqual(hashes, JSON.parse(readFileSync(manifest, "utf8")), "Gallery changed. Re-run and review.");
	mkdirSync("docs/gallery", { recursive: true });
	for (const [name, bytes] of images) writeFileSync(join("docs/gallery", name + ".png"), bytes);
} else writeFileSync(manifest, JSON.stringify(hashes));
console.log(
	publish
		? "Updated docs/gallery. Inspect the diff before committing."
		: "Review .cache/gallery, then run npm run gallery -- --publish.",
);
