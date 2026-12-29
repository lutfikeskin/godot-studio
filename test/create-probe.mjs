import assert from "node:assert/strict";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The caller owns the disposable Pi, browser profile and fixture root.
export async function checkCreate({ dir, page, find, click, open, waitNode, makeSession }) {
	const parent = join(dir, "create");
	mkdirSync(parent);
	const name = find("#game-name");
	const folder = find("#game-folder");
	const submit = find("[data-scan]");
	const alert = find('main [role="alert"]');
	await click("Yeni oyun");
	await click("2D · Körfez");
	await name.fill("Kutup Yolu");
	await folder.fill("   ");
	assert(await submit.isDisabled());
	await name.press("Enter");
	await name.fill("   ");
	await folder.fill(parent);
	assert(await submit.isDisabled());
	await folder.press("Enter");
	await name.fill(" Liman");
	await name.press("Enter");
	await alert.filter({ hasText: /başında veya sonunda/ }).waitFor();
	await submit.click();
	await alert.filter({ hasText: /başında veya sonunda/ }).waitFor();
	await name.fill("Kutup?Yolu");
	await name.press("Enter");
	await alert.filter({ hasText: /Oyun ad.*\?/ }).waitFor();
	assert.deepEqual(readdirSync(parent), []);

	await name.fill("Oluşturma");
	for (const field of [name, folder]) {
		for (const flags of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }]) {
			await field.dispatchEvent("keydown", { key: "Enter", ...flags });
			assert(await submit.isEnabled());
		}
	}
	await name.fill("Kutup Yolu");
	// Two keydowns in one task, before the button can repaint as disabled.
	await name.evaluate((field) => {
		for (let i = 0; i < 2; i++)
			field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
	});
	await find("#godot-scene").waitFor();
	assert(await find("[data-open]").isDisabled());
	assert.equal(await alert.count(), 0, "second submission collided with the first");
	assert.deepEqual(readdirSync(parent), ["Kutup Yolu"]);
	await click("Geri");
	await folder.fill(join(parent, "Kutup Yolu"));
	await folder.press("Enter");
	await find("#godot-scene").waitFor();
	await click("Geri");
	await click("Yeni oyun");
	await name.fill("Kutup Yolu");
	await folder.fill(parent);
	await folder.press("Enter");
	await alert.filter({ hasText: /zaten var.*üst klasör/ }).waitFor();
	await name.fill("İlk Liman");
	await folder.press("Enter");
	await open();
	await waitNode("/root/Bay/Pilot");
	assert.deepEqual(readdirSync(parent).sort(), ["Kutup Yolu", "İlk Liman"]);
	console.log(
		"PASS Enter creates once from either field, respects disabled/IME/trust, scans in Open and explains errors",
	);

	const selector = find('[aria-label="Proje oturumu"]');
	const labels = () => selector.evaluate((s) => Object.fromEntries(Array.from(s.options, (o) => [o.value, o.text])));
	const createBound = async () => {
		await click("Boş oturum aç");
		await page.waitForFunction(() => !!document.querySelector('[aria-label="Proje oturumu"]')?.value);
		return selector.inputValue();
	};
	const first = await createBound();
	const original = "İlk Liman · Studio";
	assert.equal((await labels())[first], original);
	await page.getByTestId("session-switch").click();
	await click("Yeni oturum");
	const second = await createBound();
	assert.notEqual(first, second);
	const options = await labels();
	assert.notEqual(options[first], options[second]);
	for (const id of [first, second]) {
		assert(options[id].includes(original));
		assert(!options[id].includes(id) && !options[id].includes(parent));
	}
	const target = find("small").filter({ hasText: /^Hedef: / });
	await find('[data-path="/root/Bay/Pilot"]').click();
	await click("Alıntıla");
	assert.equal(await target.innerText(), `Hedef: ${options[second]}`);
	await page.getByTestId("session-switch").click();
	await selector.selectOption(first);
	await target.waitFor({ state: "detached" });
	await click("Alıntıla");
	assert.equal(await target.innerText(), `Hedef: ${options[first]}`);
	await click("Projeler");
	await page.reload();
	const recent = find("[data-project]").filter({ hasText: "İlk Liman" });
	await recent.click();
	await open();
	await waitNode("/root/Bay/Pilot");
	assert.equal(await selector.inputValue(), first);
	assert.deepEqual(await labels(), options);
	await click("Projeler");
	console.log(
		"PASS same-name session labels and quote targets agree; stable labels and session restored after reload",
	);
	const id = await recent.getAttribute("data-project");
	for (const name of ["Yeni  oturum", "#1  · İlk Liman · Studio", "Lab review", "Lab  review"])
		await makeSession(id, name);
	await recent.click();
	await open();
	await waitNode("/root/Bay/Pilot");
	const display = Object.values(await labels());
	assert.equal(display.length, 7);
	assert.equal(new Set(display).size, 7);
	await click("Projeler");

	// The Kelvin sign shares a JS lowercase mapping with ASCII k but can
	// denote an entirely separate directory. Exercise a real Windows volume.
	if (process.platform !== "win32") return;
	for (const [index, folderName] of ["k", "K"].entries()) {
		await click("Yeni oyun");
		await click("2D · Körfez");
		await name.fill(folderName);
		await folder.fill(parent);
		await submit.click();
		await open();
		await waitNode("/root/Bay/Pilot");
		assert.equal(await selector.inputValue(), "");
		assert.equal(await selector.locator("option").count(), 1);
		await createBound();
		if (index === 1) {
			const { statSync } = await import("node:fs");
			assert.notEqual(
				statSync(join(parent, "k"), { bigint: true }).ino,
				statSync(join(parent, "K"), { bigint: true }).ino,
			);
		}
		await click("Projeler");
	}
	console.log("PASS distinct Windows k and K projects cannot reuse each other's bound session");
}
