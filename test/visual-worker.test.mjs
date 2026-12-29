// Real Pi server and worker, private project, scripted browser completion and faux model only.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as c, until, Workspace } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { FrameKind, ProjectScope } from "../roam/frame-access.ts";
import { Library } from "../roam/projects.ts";

const root = resolve(process.env.STUDIO_TEST_PLUGIN ?? "roam");

async function ask(h, code) {
	const call = fauxToolCall("codemode", { code });
	let toolResult;
	h.respond([
		fauxAssistantMessage([call], { stopReason: "toolUse" }),
		({ messages }) => {
			// h.results() strips images. Inspect this call in the actual next model request,
			// not an earlier authorized result still in the conversation after revocation.
			toolResult = messages.findLast((m) => m.role === "toolResult" && m.toolCallId === call.id);
			return fauxAssistantMessage([fauxText("done")]);
		},
	]);
	assert.equal((await h.ask("Fixture only.", c)).status, "done");
	assert.equal(toolResult?.toolName, "codemode");
	const text = toolResult.content.filter((item) => item.type === "text").map((item) => item.text);
	assert(!text.some((value) => value.includes("iVBORw0KGgo")), "PNG in tool text");
	// Code Mode puts its timing header and any image label before the returned JSON.
	assert(!toolResult.isError, text.at(-1).slice(0, 300));
	return { reply: JSON.parse(text.at(-1)), images: toolResult.content.filter((item) => item.type === "image") };
}

async function exercise(h, at, ctx) {
	const here = await ctx.get(Workspace, { workspace: h.workspace });
	const { thing } = await here.makeThing({ kind: FrameKind.name, name: "Godot Studio", input: {} }, ctx);
	await h.held(thing, (entry) => entry.granted.has("use"), c);
 const personRef=await ctx.get(FrameKind.contract,{workspace:h.workspace,thing});
 assert.equal(typeof personRef.picture,"undefined","picture requires the agent use tick");
	const read = async (method, input = {}) => {
		const { reply, images } = await ask(
			h,
			`return (await tools.lutfy__godot__frame__${method}(${JSON.stringify(input)})).data;`,
		);
		assert.equal(images.length, 0);
		return reply;
	};
	const picture = (id, index) =>
		ask(
			h,
			`
			const r = await tools.lutfy__godot__frame__picture(${JSON.stringify({ id, index })});
			if (r.image) image(r.image);
			const { image: png, ...metadata } = r;
			return metadata;
			`,
		);
	const denied = async (id, index) => {
		const { reply, images } = await picture(id, index);
		assert.equal(images.length, 0);
		assert.deepEqual(reply, { available: false });
	};

	await denied("no-grant", 2);
	const launch = await (await ctx.get(Library, {})).open({ folder: at.folder, scene: "board.tscn" }, ctx);
	assert(launch.frame, launch.error);
	const scope = await ctx.get(ProjectScope, { session: h.session, view: "visual-worker" });
	const { manifest, error } = await scope.preview({ at, run: `${launch.frame.token}:7:1` }, ctx);
	assert(manifest, error);
	const { ticket } = manifest;
	assert((await scope.allow({ ticket, thing }, ctx)).grant);
	const enable = async () => {
		const { task } = JSON.parse(await scope.readTrial({ ticket }, ctx));
		return { ticket, enable: true, window: task.window };
	};
	assert.equal(await scope.visuals(await enable(), ctx), false);
	assert.equal(await scope.testing(await enable(), ctx), true);
	const { revision, testing } = await read("project");
	assert.equal(testing.visuals, false);
	const check = { op: "check", path: ".", property: "exists", cmp: "eq", value: true, ms: 0 };
	const plan = JSON.stringify([{ op: "wait", ms: 20 }, check, { ...check, path: "Missing" }, check]);
	const frames = [1, 2, 3];
	const request = () => read("playtest", { revision, plan, frames });
	assert.match((await request()).error, /permission required/i);
	assert.equal(await scope.visuals({ ...(await enable()), ticket: "wrong" }, ctx), false);
	assert.equal(await scope.visuals(await enable(), ctx), true);
	const granted = (await read("project")).testing;
	assert.equal(granted.visuals, true);
	assert.equal(granted.remaining, testing.remaining);

	const { id, state } = await request();
	assert.equal(state, "queued");
	const { frame } = await scope.begin({ ticket, id }, ctx);
	assert(frame?.token);
	await denied(id, 2);
	// Exercise the full-size, poorly compressible payload across Chord, Code Mode and the model request.
	const width = 640,
		height = 360;
	const captures = [
		{ index: 1, width: 1, height: 1, rgb: "AAAA" },
		{ index: 2, width, height, rgb: randomBytes(width * height * 3).toString("base64") },
	];
	for (const capture of captures) {
		assert.equal(await scope.upload({ ticket, id, token: frame.token, capture: JSON.stringify(capture) }, ctx), true);
	}
	const observations = [
		{ index: 0, elapsed: 20 },
		{ index: 1, elapsed: 24, actual: true },
		{ index: 2, elapsed: 28, actual: false },
	];
	assert.equal(
		await scope.finishTest(
			{
				ticket,
				id,
				token: frame.token,
				error: "",
				observations: JSON.stringify(observations),
			},
			ctx,
		),
		true,
	);
	const report = await read("report", { id });
	assert.equal(report.state, "failed");
	assert.deepEqual(report.frames, frames);
	assert.deepEqual(report.observations, observations);
	assert.deepEqual(
		report.pictures.map((p) => p.index),
		[1, 2],
	);
	assert(!JSON.stringify(report).includes(captures[1].rgb.slice(0, 32)));
	await denied(id, 3); // Not reached after the failure.
	await denied("wrong-job", 2);

	// Starting a different draft must not silently relabel the earlier image or reuse it for the new job.
	const staged = await read("stage", {
		revision,
		key: "board.tscn",
		mode: "replace",
		body: JSON.stringify({ before: "Board", after: "NewBoard" }),
	});
	assert(staged.revision && staged.revision !== revision);
	const next = await read("playtest", { revision: staged.revision, plan, frames });
	assert.equal(next.state, "queued");
	await denied(next.id, 2);
	const { reply, images } = await picture(id, 2);
	assert.equal(images.length, 1);
	assert.equal(images[0].mimeType, "image/png");
	const png = Buffer.from(images[0].data, "base64");
	assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
	assert.equal(png.readUInt32BE(16), width);
	assert.equal(png.readUInt32BE(20), height);
	const sha256 = createHash("sha256").update(png).digest("hex");
	assert.deepEqual(report.pictures[1], { index: 2, width, height, sha256 });
	assert.deepEqual(reply, { available: true, id, revision, ...report.pictures[1] });
	assert.equal(await scope.visuals({ ticket, enable: false }, ctx), true);
	await denied(id, 2);
	assert.equal((await read("report", { id: next.id })).state, "error");
	assert.equal(await scope.close({ ticket }, ctx), true);
}

test("visual grant: Code Mode delivers the failed check's PNG to the faux model, not report text", async (t) => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "studio-visual-")));
	t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }));
	await writeFile(join(folder, "project.godot"), 'config_version=5\n[application]\nconfig/name="Fixture"\n');
	await writeFile(join(folder, "board.tscn"), '[gd_scene format=3]\n[node name="Board" type="Node2D"]\n');
	const server = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, c);
	let h;
	try {
		const { name, person } = await owner(server, c);
		const { signIn, machine } = await server.host.root(async (ctx) => {
			const { signIn } = await (await ctx.get(SignIns, {})).issue(
				{ person, name, provider: "test", subject: person, label: "visual", kind: "browser" },
				ctx,
			);
			const one = await ctx.get(OneThing, { kind: ThisDevice.name });
			return { signIn, machine: await until(one.thing, Boolean, ctx) };
		}, c);
		const at = { machine, folder };
		// No coding tools or execution environment: Code Mode cannot spill the image to a temp file.
		h = await testHarness(server, { plugins: [root], location: at }, c);
		await server.host.root((ctx) => exercise(h, at, ctx), c, { principal: { kind: "person", name, person, signIn } });
		assert.equal(h.errors.length, 0);
	} finally {
		try {
			await h?.close(c);
		} finally {
			await server.close(c);
		}
	}
});
