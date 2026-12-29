import { capture } from "./gallery-english.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pack } from "../roam/archive.ts";
import { encodePictures } from "../roam/pictures.ts";
import { placePng, placeWav } from "../roam/png-placement.ts";
import { hash } from "../roam/transaction.ts";
import { unpack } from "./media-trial.mjs";
import { cue } from "./wav-sample.mjs";

const readDisk = (folder) =>
	new Map(
		readdirSync(folder)
			.sort()
			.map((k) => [k, readFileSync(join(folder, k))]),
	);

function fixture(folder) {
	const key = "main.tscn";
	const [sprite] = encodePictures(
		JSON.stringify([{ index: 0, width: 12, height: 12, rgb: Buffer.alloc(432, 225).toString("base64") }]),
		[0],
	);
	const image = Buffer.from(sprite.image.data, "base64");
	writeFileSync(join(folder, "Flag.png"), image);
	writeFileSync(join(folder, "Bell.wav"), cue().wav);
	writeFileSync(join(folder, "Unused.png"), image);
	const scene = placePng(readFileSync(join(folder, key), "utf8"), "Flag.png", { x: 88, y: 144 });
	const scene2 = placeWav(scene.after, "Bell.wav", { x: 60, y: 152 });
	writeFileSync(join(folder, key), scene2.after);
}

function reopen(dir, archive, expected) {
	const fileSet = unpack(archive);
	assert.deepEqual(fileSet, expected);
	const folder = join(dir, "Restored"),
		home = join(dir, "Editor");
	mkdirSync(folder);
	mkdirSync(home);
	// Only extract names from the hard-bounded test fixture, after checking
	// every path and byte, into a separate new folder.
	for (const [key, data] of fileSet) {
		assert(/^[\w-]+\.[\w]+$/.test(key));
		writeFileSync(join(folder, key), data, { flag: "wx" });
	}
	const executable =
		process.env.GODOT_BIN ??
		(process.platform === "win32"
			? "C:/Program Files (x86)/Godot/Godot 4.7.exe"
			: process.platform === "darwin"
				? "/Applications/Godot.app/Contents/MacOS/Godot"
				: "godot");
	const env = { ...process.env };
	for (const key of [
		"HOME",
		"APPDATA",
		"LOCALAPPDATA",
		"USERPROFILE",
		"XDG_CONFIG_HOME",
		"XDG_DATA_HOME",
		"XDG_CACHE_HOME",
	])
		env[key] = home;
	for (const [name, args] of [
		["import", ["--import"]],
		["play", ["--quit-after", "6"]],
	]) {
		const result = spawnSync(
			executable,
			["--headless", "--audio-driver", "Dummy", "--path", folder, "--log-file", join(home, name + ".log"), ...args],
			{ env, windowsHide: true, timeout: 30000, encoding: "utf8" },
		);
		assert.equal(result.status, 0, result.error?.message || name);
		assert.doesNotMatch(result.stderr + result.stdout, /SCRIPT ERROR|Parse Error|ERROR:/);
		assert.match(result.stdout, /Godot Engine v4/);
	}
}

export async function checkVersions({ page, dir, find, click, open, waitNode, errors }) {
	const v = (part) => page.getByTestId("versions-" + part);
	const dialog = v("dialog");
	const close = async () => {
		await v("close").click();
		await dialog.waitFor({ state: "detached" });
	};
	const launch = async () => {
		await v("open").click();
		await dialog.waitFor();
	};
	const review = async () => {
		await v("prepare").click();
		await v("review").waitFor();
	};
	const name = "Signal Bay";
	const project = join(dir, name);
	const gallery = process.env.STUDIO_VERSIONS_GALLERY === "1";
	const one = gallery ? "Night harbor" : "Liman  · gece";
	const two = gallery ? "New beacon" : "İkinci işaret";
	const item = (title) => v("item").filter({ hasText: title });
	await launch();
	assert.equal(await v("prepare").count(), 0);
	assert.equal(await v("item").count(), 0);
	await close();
	await click("Yeni oyun");
	await click("2D · Körfez");
	await find("#game-name").fill(name);
	await find("#game-folder").fill(dir);
	await find("[data-scan]").click();
	await find("[data-open]").waitFor();
	fixture(project);
	const before = readDisk(project);
	const source = new Map(before);
	source.delete("Unused.png");
	await launch();
	await review();
	const preview = await dialog.textContent();
	for (const key of source.keys()) assert(preview.includes(key), "missing " + key);
	assert(!preview.includes("Unused.png"));
	assert(!preview.includes("extends Area2D"));
	assert.equal(await find("iframe").count(), 0, "preparing executed the project");
	await v("name").fill("Not saved");
	await v("back").click();
	await v("prepare").waitFor();
	assert.equal(await v("item").count(), 0);
	await review();
	// A change in configuration after review must not turn a ticket into
	// permission to store unseen bytes.
	const ini = join(project, "project.godot");
	writeFileSync(ini, Buffer.concat([source.get("project.godot"), Buffer.from("\n; disk changed\n")]));
	await v("name").fill("Not approved");
	await v("save").click();
	await v("error").waitFor();
	assert.equal(await v("item").count(), 0);
	await close();
	writeFileSync(ini, source.get("project.godot"));
	await launch();
	await review();
	await v("name").fill(one);
	const size = page.viewportSize();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate(() => {
		Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
		window.dispatchEvent(new Event("languagechange"));
	});
	await page.waitForFunction(
		() => document.querySelector('[data-testid="project-library"]')?.closest("[lang]")?.lang === "en",
	);
	assert.equal(await v("name").inputValue(), one);
	assert(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
	await page.evaluate(() => {
		delete navigator.languages;
		window.dispatchEvent(new Event("languagechange"));
	});
	await page.setViewportSize(size);
	await v("save").click();
	await item(one).waitFor();
	assert.equal(await v("item").count(), 1);
	assert.deepEqual(readDisk(project), before);
	assert.equal(await find("iframe").count(), 0);
	await close();
	console.log(
		"PASS project review, discard, stale source rejection, TR/EN compact version save without game execution",
	);
	const file = join(project, "main.tscn");
	writeFileSync(file, source.get("main.tscn").toString().replace("Vector2(88, 144)", "Vector2(123, 135)"));
	const current = readDisk(project);
	assert.notDeepEqual(current, before);
	await open();
	await waitNode("/root/Bay/Flag");
	await find('[data-path="/root/Bay/Flag"]').click();
	const axis = page.getByTestId("inspector").getByLabel("X konumu", { exact: true });
	await axis.waitFor();
	assert.equal(Number(await axis.inputValue()), 123);
	await axis.fill("300");
	await axis.press("Enter");
	await page.getByTestId("undo-move").and(page.locator(":enabled")).waitFor();
	assert.equal(Number(await axis.inputValue()), 300);
	await launch();
	await item(one).waitFor();
	await review();
	await v("name").fill(two);
	await v("save").click();
	await item(two).waitFor();
	assert.equal(await v("item").count(), 2);
	assert((await v("item").first().textContent()).includes(two));
	await item(two).click();
	await v("detail").waitFor();
	await v("compare").selectOption({ index: 1 });
	await v("diff").filter({ hasText: "main.tscn" }).waitFor();
	const mask = dialog.locator("bdi").filter({ hasText: name });
	await mask.waitFor();
	await capture(page, dialog, gallery ? ".cache/gallery/versions.png" : ".cache/ver-compare.png", { mask: [mask], maskColor: "#eceeed" });
	const delta = await v("diff").textContent();
	assert(
		(await v("diff").textContent()).includes(hash(current.get("main.tscn"))),
		"checkpoint did not preserve saved scene bytes",
	);
	assert(
		!(await v("diff").textContent()).includes(
			hash(Buffer.from(current.get("main.tscn").toString().replace("Vector2(123, 135)", "Vector2(300, 135)"))),
		),
	);
	assert(!delta.includes("Flag.png") && !delta.includes("project.godot"));
	await close();
	assert.equal(Number(await axis.inputValue()), 300, "disk checkpoint reset the Inspector");
	assert.equal(await page.getByTestId("quote-preview").count(), 0);
	assert.equal(await find('[aria-label="Proje oturumu"]').inputValue(), "");
	assert.deepEqual(readDisk(project), current);
	console.log("PASS editor history, manifest comparison and no agent reference or change to game files");

	// The history belongs to the signed-in person, not the game directory,
	// editor tab or browser's recent-project list.
	await click("Projeler");
	await find("#game-folder").waitFor();
	const moved = join(dir, "Moved");
	renameSync(project, moved);
	await page.reload();
	await find("#game-folder").waitFor();
	await launch();
	await item(one).waitFor();
	await item(one).click();
	await v("detail").waitFor();
	const pending = page.waitForEvent("download");
	await v("download").click();
	const fileOut = await pending;
	const archive = readFileSync(await fileOut.path());
	assert.equal(
		hash(archive),
		hash(
			pack(
				new Map([
					["project.godot", source.get("project.godot")],
					["main.tscn", source.get("main.tscn")],
					["pilot.gd", source.get("pilot.gd")],
					["Flag.png", source.get("Flag.png")],
					["Bell.wav", source.get("Bell.wav")],
				]),
			),
		),
	);
	reopen(dir, archive, source);
	assert.deepEqual(readDisk(moved), current);
	await page.setViewportSize({ width: 770, height: 390 });
	const detail = v("detail");
	await detail.evaluate((el) => {
		el.scrollTop = el.scrollHeight;
	});
	await v("remove").click();
	await v("confirm-remove").waitFor();
	await page.waitForFunction(() => document.querySelector('[data-testid="versions-confirm"]')?.scrollTop === 0);
	const identity = v("confirm").locator("bdi").filter({ hasText: one }).first();
	await identity.waitFor();
	assert.equal(await identity.textContent(), one);
	assert.equal(await identity.evaluate((el) => getComputedStyle(el).whiteSpace), "break-spaces");
	assert(
		await identity.evaluate((el) => {
			const y = el.getBoundingClientRect().y;
			return y >= 0 && y < window.innerHeight;
		}),
	);
	await close();
	await page.setViewportSize(size);
	await launch();
	// An item can disappear while its summary is still visible in
	// another tab. Reject retrieval rather than switching targets.
	const other = await page.context().newPage();
	await other.goto(page.url());
	const another = (id) => other.getByTestId("versions-" + id);
	await another("open").click();
	const stale = another("item").filter({ hasText: one });
	await stale.waitFor();
	await item(one).click();
	await v("remove").click();
	await v("confirm-remove").click();
	await item(two).waitFor();
	await item(one).waitFor({ state: "detached" });
	await stale.click();
	await another("error").waitFor();
	assert.equal(await another("download").count(), 0);
	await another("remove").click();
	await another("confirm-remove").waitFor();
	assert((await another("confirm").textContent()).includes(one));
	await another("cancel").click();
	await other.close();
	console.log(
		"PASS temporary Inspector excluded, compact confirmation and stale second tab cannot download a missing version",
	);
	assert.equal(await v("item").count(), 1);
	assert.deepEqual(readDisk(moved), current);
	assert.deepEqual(errors, []);
	console.log(
		"PASS owner recovery after project move and page reload, byte-identical ZIP, native headless Godot import and launch, guarded delete",
	);
}
