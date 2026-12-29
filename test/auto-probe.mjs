import { capture } from "./gallery-english.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { until, withTicks } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { FrameKind } from "../roam/frame-access.ts";

// A scripted worker in an isolated Pi. Never send game content to a
// provider. Exercise the real owner controls, Godot Web input and disk.
export async function checkAuto({ page, dir, find, click, open, waitNode, errors, pi, ctx, fields }) {
	const id = (name) => page.getByTestId(name);
	const a = (name) => id("auto-" + name);
	const name = "Delta Bay";
	const game = join(dir, name);
	const disk = () =>
		Object.fromEntries(
			readdirSync(game)
				.sort()
				.map((k) => [k, readFileSync(join(game, k), "utf8")]),
		);
	await click("Yeni oyun");
	await click("2D · Körfez");
	await find("#game-name").fill(name);
	await find("#game-folder").fill(dir);
	await find("[data-scan]").click();
	await open();
	const initial = disk();
	const path = "/root/Bay/Pilot";
	const axis = id("inspector").getByLabel("X konumu", { exact: true });
	const select = async () => {
		await waitNode(path);
		await find('[data-path="' + path + '"]').click();
		await axis.waitFor();
	};
	await select();
	await click("Boş oturum aç");
	await find("[data-project-access]").waitFor();
	await find("[contenteditable=true], textarea").first().waitFor();
	const session = await find('[aria-label="Proje oturumu"]').inputValue();
	assert(session);
	assert.equal(Number(await axis.inputValue()), 320);
	await axis.fill("208");
	await axis.press("Enter");
	await id("changes-open").waitFor();
	assert.equal(await id("quote-preview").count(), 0);
	await id("changes-open").click();
	await id("changes-quote").click();
	const preview = id("quote-preview");
	await preview.waitFor();
	const frozen = await preview.textContent();
	assert(!(await fields()).includes("Görsel değişiklikler"));
	assert.equal(await find("[data-agent-access]").count(), 0);
	await find("[data-add-quote]").click();
	await preview.waitFor({ state: "detached" });
	await page.waitForFunction(() =>
		Array.from(document.querySelectorAll("[contenteditable=true],textarea")).some((el) =>
			(el.innerText || el.value || "").includes("Görsel değişiklikler"),
		),
	);
	// Our stand-in is given this exact inspected text, not the live node.
	const quote = JSON.parse(frozen.split("\n").slice(1, -1).join("\n"));
	assert.equal(quote.scene, "res://main.tscn");
	assert.deepEqual(quote.changes, [{ path, field: "position", before: [320, 180], after: [208, 180] }]);
	await axis.fill("260");
	await axis.press("Enter");
	await page.waitForFunction(() => document.querySelector('[data-axis="x"] input')?.value === "260");
	assert.deepEqual(disk(), initial);
	console.log("PASS no implicit reference, explicitly inserted frozen X=208 differs from live X=260; no disk write");
	await click("Erişimi incele");
	const chooser = page.getByRole("dialog", { name: "Proje kaynakları" });
	await chooser.getByRole("checkbox").check();
	await click("Proje Review’ı başlat · 15 dk");
	await chooser.getByText("Agent ile oyun testi · kapalı", { exact: true }).click();
	assert.equal(await a("enable").count(), 0);
	await click("3 oyun testine izin ver");
	await a("details").waitFor();
	const arm = async () => {
		await a("details").locator("summary").click();
		assert(await a("enable").isDisabled());
		await a("consent").click();
		const button = a("enable");
		await button.and(find(":enabled")).waitFor();
		await button.click();
		await a("active").waitFor();
		await chooser.getByRole("button", { name: "Kapat", exact: true }).click();
	};
	const { thing, at } = await pi.host.root(async (c) => {
		const store = await thingsStore(pi.host, c);
		const found = (await store.placesIn(session, c)).find((row) => row.kind === FrameKind.name);
		assert(found?.thing);
		const one = await c.get(OneThing, { kind: ThisDevice.name });
		return { thing: found.thing, at: { machine: await until(one.thing, Boolean, c), folder: game } };
	}, ctx);
	const permission = () =>
		pi.host.root(
			async (c) => {
				const ref = withTicks(await c.get(FrameKind.contract, { workspace: session, thing }), "use");
				const result = await ref.project({ at, query: {} }, c);
				assert(result.available);
				return JSON.parse(result.data).auto;
			},
			ctx,
			{ principal: { kind: "worker", session } },
		);
	assert.equal(await permission(), undefined);
	// The keyboard repeat arriving on a newly enabled control must
	// not turn a checkbox gesture into a write grant.
	await a("details").locator("summary").click();
	await a("consent").focus();
	await page.keyboard.down("Space");
	try {
		if (await a("enable").isDisabled()) await a("consent").click();
		await a("enable").and(find(":enabled")).waitFor();
		await a("enable").focus();
		assert(await a("enable").evaluate((el) => el === document.activeElement));
		await page.keyboard.down("Space");
	} finally {
		await page.keyboard.up("Space");
	}
	await page.waitForTimeout(320);
	assert.equal(await permission(), undefined);
	assert.equal(await a("active").count(), 0);
	await a("details").locator("summary").click();
	const originalSize = page.viewportSize();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate(() => {
		Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
		window.dispatchEvent(new Event("languagechange"));
	});
	await find('dialog[open][aria-label="Project resources"]').waitFor();
	await a("details").locator("summary").click();
	assert(await a("enable").isDisabled());
	await a("consent").click();
	assert(await a("enable").isEnabled());
	assert(await find("dialog[open]").evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
	await page.evaluate(() => {
		delete navigator.languages;
		window.dispatchEvent(new Event("languagechange"));
	});
	await chooser.waitFor();
	await page.setViewportSize(originalSize);
	assert(await a("enable").isDisabled(), "permission checkbox survived a language reset");
	await arm();
	const revoked = await permission();
	assert(revoked);
	await a("stop").click();
	await a("active").waitFor({ state: "detached" });
	assert.equal(await permission(), undefined);
	await click("İzni yönet");
	await arm();
	const firstFrame = await find("iframe").first().getAttribute("src");
	const summary = process.env.STUDIO_AUTO_GALLERY
		? "Move the captain to the start position in the quote."
		: "Kaptanın başlangıç konumunu onaylanan alıntıya göre kaydet.";
	let after;
	await pi.host.root(
		async (c) => {
			const ref = withTicks(await c.get(FrameKind.contract, { workspace: session, thing }), "use");
			const read = (result) => {
				assert(result.available);
				return JSON.parse(result.data);
			};
			const key = quote.scene.slice(6);
			const project = read(await ref.project({ at, query: { key } }, c));
			let { revision } = project;
			assert.equal(project.scene, key);
			assert.equal(project.text, initial[key]);
			assert(project.auto && project.auto !== revoked);
			assert.equal(project.testing.visuals, false);
			const [{ before, after: to }] = quote.changes;
			const position = ([x, y]) => "position = Vector2(" + x + ", " + y + ")";
			assert(project.text.includes('[node name="Pilot" type="Area2D" parent="."]\n' + position(before)));
			after = project.text.replace(position(before), position(to));
			const plan = JSON.stringify([
				{ op: "check", path: "Pilot", property: "x", cmp: "eq", value: to[0], ms: 100 },
				{ op: "press", key: "ArrowRight", ms: 600 },
				{ op: "check", path: "Pilot", property: "x", cmp: "gte", value: to[0] + 55, ms: 300 },
			]);
			const run = async () => {
				const job = read(await ref.playtest({ at, edit: { revision, scene: key, plan } }, c));
				assert(job.id, job.error);
				for (let i = 0; i < 16; i++) {
					const report = read(await ref.report({ at, id: job.id }, c));
					if (report.state === "queued" || report.state === "running") continue;
					assert.equal(report.revision, revision);
					console.log("TRIAL", report.state, JSON.stringify(report.observations));
					assert.deepEqual(disk(), initial);
					return report;
				}
				assert.fail("No terminal trial report");
			};
			const beforeTest = await run();
			assert.equal(beforeTest.state, "failed");
			assert.equal(beforeTest.observations[0].actual, 320);
			const body = JSON.stringify({ before: position(before), after: position(to) });
			const staged = read(await ref.stage({ at, edit: { key, revision, mode: "replace", body } }, c));
			assert.equal(staged.status, "staged-in-memory", staged.error);
			revision = staged.revision;
			assert.equal(read(await ref.project({ at, query: { key } }, c)).text, after);
			const submit = async (auto) => read(await ref.submit({ at, edit: { revision, summary, auto } }, c));
			assert.match((await submit(project.auto)).error, /fresh passing/);
			let token = project.auto;
			if (process.argv[2] === "--task") {
				token = await (await import("./task-probe.mjs")).continueTask({
					page,
					find,
					click,
					chooser,
					arm,
					revision,
					after,
					submit,
					token,
					project: async () => read(await ref.project({ at, query: { key } }, c)),
					stage: async (body) => {
						const updated = read(await ref.stage({ at, edit: { key, revision, mode: "file", body } }, c));
						assert.equal(updated.status, "staged-in-memory", updated.error);
						revision = updated.revision;
						return revision;
					},
				});
				assert.deepEqual(disk(), initial);
			}
			const passed = await run();
			assert.equal(passed.state, "passed");
			assert.equal(passed.observations[0].actual, 208);
			assert(passed.observations[2].actual >= 263);
			assert.match((await submit(undefined)).error, /permission/);
			assert.deepEqual(disk(), initial);
			const applied = await submit(token);
			assert.equal(applied.status, "applied-auto", applied.error);
			assert.equal(applied.test, passed.id);
			assert.deepEqual(applied.files, [key]);
			assert.deepEqual(disk(), { ...initial, [key]: after });
			assert(!(await ref.project({ at, query: {} }, c)).available);
		},
		ctx,
		{ principal: { kind: "worker", session } },
	);
	assert.equal(await find("iframe").first().getAttribute("src"), firstFrame);
	assert.equal(Number(await axis.inputValue()), 260);
	await a("active").waitFor({ state: "detached" });
	await click("Kayıt ve geri alma");
 assert.equal(await id("reload-saved").count(),0);
 const receipt = a("receipt");
	await receipt.waitFor();
	await receipt.locator('[data-trial-state="passed"]').waitFor();
	assert((await receipt.textContent()).includes(summary));
	assert((await receipt.textContent()).includes("Vector2(208, 180)"));
	assert.equal(await a("line").locator('[data-part="after"]').textContent(), "position = Vector2(208, 180)");
	assert.equal(await page.getByRole("button", { name: /^\d+ dosyaya uygula$/ }).count(), 0);
	if (process.env.STUDIO_AUTO_GALLERY) {
		const dialog = page.getByRole("dialog", { name: "Godot Studio Review" });
		const location = dialog.locator("small").filter({ hasText: "Project: " });
		await capture(page, dialog, ".cache/gallery/auto.png", { mask: [location], maskColor: "#eceeed" });
	}
	await receipt.locator("details summary").filter({ hasText: "Dosyanın tamamını karşılaştır" }).click();
	assert.equal(await receipt.locator('[data-testid="bundle-diff"] [data-part="after"]').textContent(), after);
	console.log("PASS fresh WebGL player input, exact-tested-file Auto commit, receipt, no automatic game reload");
	await click("Sahneyi yeniden aç");
	await id("inspector").waitFor({ state: "detached" });
	await select();
	assert.equal(Number(await axis.inputValue()), 208);
	assert(await id("undo-move").isDisabled());
	await click("Kayıt ve geri alma");
	await click("Dosya değişikliğini geri al");
	await receipt.waitFor({ state: "detached" });
	assert.deepEqual(disk(), initial);
	await click("Sahneyi yeniden aç");
	await id("inspector").waitFor({ state: "detached" });
	await select();
	assert.equal(Number(await axis.inputValue()), 320);
	assert(!(await a("active").count()));
	assert.deepEqual(errors, []);
	console.log(
		"PASS saved visual change after explicit reload; independent file Undo restored original bytes and X=320",
	);
}
