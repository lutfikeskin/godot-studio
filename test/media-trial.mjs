import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { until, withTicks } from "@earendil-works/pi-roam/v1";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { FrameKind } from "../roam/frame-access.ts";

export function unpack(data) {
	const files = new Map();
	for (let i = 0; data.readUInt32LE(i) === 0x04034b50; ) {
		const n = data.readUInt16LE(i + 26),
			bytes = data.readUInt32LE(i + 18),
			start = i + 30 + n;
		files.set(data.toString("utf8", i + 30, start), inflateRawSync(data.subarray(start, start + bytes)));
		i = start + bytes;
	}
	return files;
}

// The isolated Pi owner creates a session and grants a test with each listed
// media type explicitly. No model call, frame grant or writes by the agent.
export async function mediaTrial({ page, click, pi, ctx, folder, keys, extra, plan }) {
	const get = (id) => page.getByTestId(id);
	const session = page.locator('[aria-label="Proje oturumu"]');
	await click("Boş oturum aç");
	await click("Erişimi incele");
	const chooser = page.getByRole("dialog", { name: "Proje kaynakları" });
	for (const [type, key] of Object.entries(keys)) {
		const list = get("project-" + type + "s");
		await list.locator("summary").click();
		assert((await list.textContent()).includes(key));
	}
	await chooser.getByText("Godot’a aktar", { exact: true }).click();
	const downloading = page.waitForEvent("download");
	await click("Godot kaynak ZIP’ini indir");
	const archive = readFileSync(await (await downloading).path());
	const entries = unpack(archive);
	for (const key of Object.values(keys))
		assert.deepEqual(entries.get(key), readFileSync(join(folder, key)), key + " ZIP mismatch");
	for (const marker of [".import", "__studio", ".ctex"]) assert(!archive.includes(Buffer.from(marker)));
	await chooser.getByRole("checkbox").check();
	await click("Proje Review’ı başlat · 15 dk");
	await chooser.getByText("Agent ile oyun testi · kapalı", { exact: true }).click();
	const tests = chooser.getByRole("button", { name: "3 oyun testine izin ver", exact: true });
	for (const type of Object.keys(keys)) {
		const consent = get(type + "-test-consent").getByRole("checkbox");
		assert(!(await consent.isChecked()) && (await tests.isDisabled()));
		await consent.check();
	}
	await tests.click();
	await chooser.getByText("Agent ile oyun testi · izin açık", { exact: true }).waitFor();
	await page.keyboard.press("Escape");
	await chooser.waitFor({ state: "hidden" });
	const sid = await session.inputValue();
	assert(sid);
	await pi.host.root(
		async (c) => {
			const store = await thingsStore(pi.host, c);
			const thing = (await store.placesIn(sid, c)).find((row) => row.kind === FrameKind.name)?.thing;
			assert(thing);
			const one = await c.get(OneThing, { kind: ThisDevice.name });
			const at = { folder, machine: await until(one.thing, (v) => !!v, c) };
			const ref = withTicks(await c.get(FrameKind.contract, { workspace: sid, thing }), "use");
			const parse = (result) => {
				assert(result.available);
				return JSON.parse(result.data);
			};
			const info = parse(await ref.project({ at, query: {} }, c));
			for (const key of Object.values(keys)) {
				assert(!JSON.stringify(info).includes(readFileSync(join(folder, key)).toString("base64")));
				assert(parse(await ref.project({ at, query: { key } }, c)).error, "media readable as source");
			}
			const steps = plan ?? [
				{ op: "check", path: keys.png.slice(0, -4), property: "x", cmp: "eq", value: 416.5, ms: 350 },
				{ op: "press", key: "ArrowRight", ms: 550 },
				{ op: "check", path: "Pilot", property: "x", cmp: "gte", value: 340, ms: 450 },
			];
			if (extra) steps.push(extra);
			const edit = { revision: info.revision, plan: JSON.stringify(steps) };
			const frames = parse(await ref.playtest({ at, edit: { ...edit, frames: [0] } }, c));
			assert.match(frames.error, /separate/i);
			const { id } = parse(await ref.playtest({ at, edit }, c));
			assert(id);
			let report;
			for (let n = 0; n < 15; n++) {
				report = parse(await ref.report({ at, id }, c));
				if (!["queued", "running"].includes(report.state)) break;
			}
			assert.equal(
				report.state,
				"passed",
				JSON.stringify({ state: report.state, observations: report.observations, error: report.error }).slice(
					0,
					800,
				),
			);
			assert(!report.pictures);
			assert.equal(report.observations.length, steps.length);
		},
		ctx,
		{ principal: { kind: "worker", session: sid } },
	);
}
