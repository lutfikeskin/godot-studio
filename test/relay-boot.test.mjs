import assert from "node:assert/strict";
import { test } from "node:test";
import { relayDelay, relayProgress } from "../roam/relay-boot.ts";
import { localizeIssue } from "../roam/issues.ts";

const first = { channel: "studio.1", type: "relayBoot", phase: "download", mib: 0 };
test("Relay startup: accept only bounded monotonic progress and a one-way switch to buffered mode", () => {
	const start = relayProgress(first);
	assert.deepEqual(start, { phase: "download", mib: 0 });
	for (const packet of [
		null,
		{},
		[],
		{ ...first, channel: "other" },
		{ ...first, type: "scene" },
		{ ...first, phase: "started" },
		...[NaN, Infinity, 65, -1, 0.5, "1", true, null].map((mib) => ({ ...first, mib })),
	])
		assert.equal(relayProgress(packet), undefined);
	assert.equal(relayProgress(first, start), undefined);
	const progress = relayProgress({ ...first, mib: 12 }, start);
	assert.equal(progress.mib, 12);
	assert.equal(relayProgress(first, progress), undefined);
	const retry = relayProgress({ ...first, phase: "buffer", mib: 12 }, progress);
	assert.equal(retry.phase, "buffer");
	assert.equal(relayProgress({ ...first, mib: 13 }, retry), undefined);
	assert.equal(relayProgress({ ...first, phase: "buffer", mib: 13 }, retry).mib, 13);
});
test("Relay startup: no more than one minute of idle time and three minutes in total", () => {
	assert.equal(relayDelay(10, 10), 60000);
	assert.equal(relayDelay(10, 30100), 60000);
	assert.equal(relayDelay(10, 170010), 10000);
	assert.equal(relayDelay(10, 180011), 0);
});
test("Relay startup failures have distinct English messages and preserve the original UI language", () => {
	for (const [tr, en] of [
		["Relay Point dosyaları indirilemedi. Bağlantını kontrol edip tekrar dene.", "Could not download Relay Point."],
		["WebGL 2 kullanılamıyor. Donanım hızlandırmalı bir tarayıcıda açmayı dene.", "WebGL 2 is unavailable."],
		["WebAssembly başlatılamadı. Relay Point’i güncel bir tarayıcıda açmayı dene.", "WebAssembly could not start."],
		["Relay Point zaman aşımına uğradı. Bağlantını kontrol edip tekrar dene.", "Relay Point timed out."],
		["Relay Point yükleyicisi yanıt vermedi. Sayfayı yenile.", "The Relay Point loader did not respond."],
		["Relay Point başlatılamadı. Tekrar dene.", "Could not start Relay Point."],
		["Godot yükleyicisi açılamadı. Sayfayı yenile.", "The Godot loader could not start."],
	]) {
		assert.equal(localizeIssue(tr, "tr"), tr);
		assert(localizeIssue(tr, "en").startsWith(en));
	}
});
