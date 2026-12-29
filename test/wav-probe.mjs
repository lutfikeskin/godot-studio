import { capture } from "./gallery-english.mjs";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePictures } from "../roam/pictures.ts";
import { placePng } from "../roam/png-placement.ts";
import { hash } from "../roam/transaction.ts";
import { cue, marker } from "./wav-sample.mjs";
import { mediaTrial } from "./media-trial.mjs";

const { wav, pcm } = cue();
const sound = "Sonar.wav";
const image = "Emblem.png";
const disk = (folder) => Object.fromEntries(readdirSync(folder).map((f) => [f, readFileSync(join(folder, f))]));
// Collect only the local synthetic buffer's shape and one frame. Leave the
// browser's scheduling intact and put a silent gain node before the output.
async function observeAudio(page) {
	await page.evaluate(() => {
		const p = (window.audition = { starts: [], closed: 0, stops: [] });
		const proto = AudioBufferSourceNode.prototype,
			start = proto.start;
		proto.start = function (...args) {
			const b = this.buffer;
			this.started = this.context.currentTime;
			p.starts.push([b.numberOfChannels, b.sampleRate, b.length, b.getChannelData(0)[0], b.getChannelData(1)[0]]);
			return start.apply(this, args);
		};
		const stop = proto.stop;
		proto.stop = function (...args) {
			p.stops.push(this.context.currentTime - this.started);
			return stop.apply(this, args);
		};
		const connect = AudioNode.prototype.connect;
		AudioNode.prototype.connect = function (dest, ...args) {
			if (!(dest instanceof AudioDestinationNode)) return connect.call(this, dest, ...args);
			const mute = this.context.createGain();
			mute.gain.value = 0;
			connect.call(mute, dest);
			connect.call(this, mute, ...args);
			return dest;
		};
		const close = AudioContext.prototype.close;
		AudioContext.prototype.close = function () {
			p.closed++;
			return close.call(this);
		};
	});
}

// This disposable starter plays a sonar cue on the first right press and
// displays a public completion message only after the actual player finishes.
function addFixture(folder) {
	const body = readFileSync(join(folder, "main.tscn"), "utf8");
	const player = placePng(body, image, { x: 416.5, y: 180 });
	writeFileSync(join(folder, "main.tscn"), player.after);
	const [png] = encodePictures(
		JSON.stringify([{ index: 0, width: 8, height: 8, rgb: Buffer.alloc(192, 163).toString("base64") }]),
		[0],
	);
	writeFileSync(join(folder, image), Buffer.from(png.image.data, "base64"));
	const path = join(folder, "pilot.gd");
	writeFileSync(
		path,
		readFileSync(path, "utf8") +
			`
    var sonar := get_node_or_null("../Sonar") as AudioStreamPlayer2D
    var course := get_node("../HUD/Course") as Label
    if sonar == null:
        course.text = "No sonar installed"
    elif not fired:
        course.text = "Ready for sonar"
    elif sonar.playing:
        course.text = "Sonar in progress: %.3f" % sonar.get_playback_position()
    if sonar != null and not fired and Input.is_action_just_pressed("ui_right"):
        var sound := sonar.stream as AudioStreamWAV
        if sound == null or sonar.playing:
            fired = true
            course.text = "Missing stream or already playing"
            return
        course.text = "Sending sonar pulse"
        fired = true
        sonar.finished.connect(report.bind(sound), CONNECT_ONE_SHOT)
        sonar.play()

var fired := false

func report(sound: AudioStreamWAV) -> void:
    var status := get_node("../HUD/Course") as Label
    status.text = "Sonar complete: %d Hz / %d frames" % [sound.mix_rate, sound.get_length() * sound.mix_rate]
`,
	);
}
export async function checkWav({ page, dir, find, click, open, waitNode, errors, pi, ctx }) {
	const get = (id) => page.getByTestId(id);
	const ui = (id) => get("png-" + id);
	const waveform = get("wav-waveform"),
		listen = get("wav-listen"),
		dialog = ui("dialog");
	const viewport = find('iframe[title^="Godot ·"]');
	const upload = async (bytes) => ui("file").setInputFiles({ name: sound, mimeType: "audio/wav", buffer: bytes });
	await observeAudio(page);
	const readAudio = () => page.evaluate(() => window.audition);
	async function exercise(bay) {
		const name = bay ? "WAV Bay" : "WAV Plateau";
		const folder = join(dir, name);
		await click("Yeni oyun");
		await click(bay ? "2D · Körfez" : "3D · Plato");
		await find("#game-name").fill(name);
		await find("#game-folder").fill(dir);
		await find("[data-scan]").click();
		await find("[data-open]").waitFor();
		if (bay) addFixture(folder);
		const before = disk(folder);
		await open();
		const root = bay ? "/root/Bay" : "/root/Plateau";
		const anchor = root + (bay ? "/Pilot" : "/Block");
		await waitNode(anchor);
		const first = await viewport.elementHandle();
		const initial = await readAudio();
		await ui("open").click();
		if (bay) {
			await upload(wav.subarray(0, -2));
			await ui("prepare").click();
			await ui("error").waitFor();
			assert(!(await listen.isVisible()) && !(await ui("apply").isVisible()));
			assert.deepEqual(disk(folder), before);
		}
		await upload(wav);
		assert.equal(await ui("stem").inputValue(), "Sonar");
		if (bay) await ui("x").fill("172,5");
		else await ui("z").fill("-1.25");
		await ui("prepare").click();
		await waveform.waitFor();
		assert(
			await waveform.evaluate((c) => {
				const a = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
				let count = 0;
				for (let i = 3; i < a.length; i += 4) if (a[i] > 0) count++;
				return count > 500 && count < c.width * c.height * 0.8;
			}),
		);
		const text = await dialog.textContent();
		assert(text.includes(hash(wav)) && !text.includes(marker));
		assert(text.includes("AudioStreamPlayer" + (bay ? "2D" : "3D")));
		assert.deepEqual(await readAudio(), initial, "preparing a WAV started audio");
		assert.deepEqual(disk(folder), before);
		if (bay) {
			const mask = dialog.locator("small > bdi").filter({ hasText: name });
			await mask.waitFor();
			await capture(page, dialog, process.env.STUDIO_WAV_GALLERY === "1" ? ".cache/gallery/wav-review.png" : ".cache/wav-review.png", { mask: [mask], maskColor: "#eceeed" });
			await listen.evaluate((el) => el.click());
			assert.deepEqual(await readAudio(), initial, "untrusted audition");
			await listen.dblclick({ delay: 100 });
			await page.waitForFunction(() => window.audition.starts.length === 1);
			const [channels, rate, frames, left, right] = (await readAudio()).starts[0];
			assert.deepEqual([channels, rate, frames], [2, 11025, 22050]);
			for (const [sample, index] of [
				[left, 0],
				[right, 2],
			])
				assert(Math.abs(sample - (pcm.readInt16LE(index) / 32768) * 0.2) < 1e-6);
			await page.waitForFunction(() => window.audition.closed === 1);
			assert((await readAudio()).stops[0] < 1.5, "rapid Stop ignored");
			await listen.click();
			await page.waitForFunction(() => window.audition.starts.length === 2);
			await page.keyboard.press("Escape");
			await dialog.waitFor({ state: "hidden" });
			await page.waitForFunction(() => window.audition.closed === 2);
			assert((await readAudio()).stops[1] < 1.5, "Escape did not stop playback promptly");

			// Holding Stop through the natural end cannot start a fresh source.
			await ui("open").click();
			await upload(wav);
			await ui("prepare").click();
			await listen.click();
			await page.waitForFunction(() => window.audition.starts.length === 3);
			await page.keyboard.down("Space");
			try {
				await page.waitForFunction(() => window.audition.closed === 3);
			} finally {
				await page.keyboard.up("Space");
			}
			await page.waitForTimeout(120);
			assert.equal((await readAudio()).starts.length, 3);

			// Hold a genuine resume response until after review is dismissed.
			await page.evaluate(() => {
				const resume = AudioContext.prototype.resume;
				const barrier = Promise.withResolvers();
				window.releaseResume = barrier.resolve;
				AudioContext.prototype.resume = function () {
					AudioContext.prototype.resume = resume;
					window.waitingForResume = true;
					return resume.call(this).then(() => barrier.promise);
				};
			});
			await listen.click();
			await page.waitForFunction(() => window.waitingForResume);
			await ui("close").click();
			await dialog.waitFor({ state: "hidden" });
			await page.evaluate(() => window.releaseResume());
			await page.waitForFunction(() => window.audition.closed === 4);
			assert.equal((await readAudio()).starts.length, 3);
			assert.deepEqual(disk(folder), before);
			await ui("open").click();
			await upload(wav);
			await ui("x").fill("172,5");
			await ui("prepare").click();
			await waveform.waitFor();
		} else {
			const size = page.viewportSize();
			await page.setViewportSize({ width: 390, height: 844 });
			await page.evaluate(() => {
				document.documentElement.dataset.colorScheme = "dark";
				Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
				window.dispatchEvent(new Event("languagechange"));
			});
			await ui("apply").filter({ hasText: "Apply to both files" }).waitFor();
			assert(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
			const mask = dialog.locator("small > bdi").filter({ hasText: name });
			await mask.waitFor();
			await dialog.screenshot({
				path: ".cache/wav-compact.png",
				mask: [mask],
				maskColor: "#414143",
				animations: "disabled",
			});
			await page.evaluate(() => {
				document.documentElement.dataset.colorScheme = "light";
				delete navigator.languages;
				window.dispatchEvent(new Event("languagechange"));
			});
			await ui("apply").filter({ hasText: "İki dosyaya uygula" }).waitFor();
			await page.setViewportSize(size);
		}
		const diff = ui("diff");
		await diff.locator("summary").click();
		const after = await diff.locator('pre[data-part="after"]').textContent();
		assert(after.includes('path="res://Sonar.wav"') && !after.includes("autoplay"));
		assert(after.includes(bay ? "Vector2(172.5, 180)" : "Vector3(0, 2, -1.25)"));
		await ui("apply").click();
		await ui("receipt").waitFor();
		const installed = { ...before, "main.tscn": Buffer.from(after), [sound]: wav };
		assert.deepEqual(disk(folder), installed);
		assert(await first.evaluate((el) => el.isConnected));
		const node = find('[data-path="' + root + '/Sonar"]');
		assert.equal(await node.count(), 0, "automatic game execution");
		await ui("reload").click();
		await waitNode(root + "/Sonar");
		await get("assets-toggle").click();
		const card = find('[data-testid="asset-card"][data-key="Sonar.wav"]');
		assert.equal(await card.getAttribute("data-kind"), "sound");
		await card.click();
		const meta = await get("asset-browser").locator("[data-selectable]").innerText();
		assert(meta.includes("11025 Hz") && meta.includes("Stereo") && !meta.includes(marker));
		await get("assets-toggle").click();
		assert.equal(await find('[aria-label="Proje oturumu"]').inputValue(), "");
		if (!bay) {
			await ui("open").click();
			await ui("undo").click();
			await ui("undone").waitFor();
			assert.deepEqual(disk(folder), before);
			assert(await node.isVisible());
			await ui("reload").click();
			await node.waitFor({ state: "detached" });
			await waitNode(anchor);
			assert.equal(await node.count(), 0);
			await click("Projeler");
			await find("#game-folder").waitFor();
			console.log("PASS WAV 3D placement, compact EN/TR review, shelf and byte-exact Undo");
			return;
		}
		await mediaTrial({
			page,
			click,
			pi,
			ctx,
			folder,
			keys: { png: image, wav: sound },
			extra: {
				op: "check",
				path: "HUD/Course",
				property: "text",
				cmp: "eq",
				value: "Sonar complete: 11025 Hz / 22050 frames",
				ms: 4000,
			},
		});
		assert.deepEqual(disk(folder), installed);
		assert.equal((await readAudio()).starts.length, 3, "game or project sharing triggered owner playback");
		console.log(
			"PASS WAV explicit muted audition, 2D placement, mixed owner ZIP/consent and real WebGL sonar completion after ArrowRight",
		);
	}
	await exercise(false);
	await exercise(true);
	assert.deepEqual(errors, []);
}
