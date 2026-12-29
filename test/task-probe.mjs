import { english } from "./gallery-english.mjs";
import assert from "node:assert/strict";

// Insert a permission boundary into the real Delta Bay run, after the
// baseline failure and the source repair, before the clean retry.
export async function continueTask({
	page,
	find,
	click,
	chooser,
	arm,
	revision,
	after,
	submit,
	token,
	project,
	stage,
}) {
	const id = (name) => page.getByTestId("task-" + name);
	const open = () => id("summary").click();
	const enable = id("renew"),
		consent = id("consent");
	const checked = async () => {
		assert(await enable.isDisabled());
		await consent.click();
		await enable.and(find(":enabled")).waitFor();
	};
	const before = await project();
	assert.equal(before.task.runs, 1);
	assert.equal(before.task.edits, 1);
	assert.equal(before.task.renewals, 0);
	assert.equal(before.revision, revision);
	await click("İzni yönet");
	await id("summary").and(find('[data-edits="1"][data-runs="1"]')).waitFor();
	await open();
	await id("timeline").locator('li[data-kind="test"][data-current="false"]').waitFor();
	await id("timeline").locator('li[data-kind="edit"][data-current="true"]').waitFor();
	assert((await id("changed").textContent()).includes("main.tscn"));
	assert(await enable.isDisabled());
	// Change only this private page's wall clock, not the machine,
	// server or game. Displayed remaining time must not jump backwards.
	const remaining = async () => {
		const match = (await id("details").textContent()).match(/Kalan süre (\d+):(\d+)/);
		assert(match);
		return Number(match[1]) * 60 + Number(match[2]);
	};
	const countdown = await remaining();
	await page.evaluate(() => {
		window.originalDateNow = Date.now;
		Date.now = () => window.originalDateNow() - 480000;
	});
	try {
		await page.waitForTimeout(1200);
		assert((await remaining()) < countdown);
	} finally {
		await page.evaluate(() => {
			Date.now = window.originalDateNow;
			delete window.originalDateNow;
		});
	}
	if (process.env.STUDIO_TASK_GALLERY) {
		// Switching languages collapses the panel and clears consent.
		await english(page, async () => {
			await find('dialog[open][aria-label="Project resources"]').waitFor();
			await open();
			await id("timeline").waitFor();
			await id("details").screenshot({ path: ".cache/gallery/task.png", animations: "disabled" });
		});
		await chooser.waitFor();
		await open();
		await id("timeline").waitFor();
	}
	// Revoke an actual execution grant. Neither that nor Auto can
	// cross the renewal. Historical test details are discarded.
	const off = chooser.getByRole("button", { name: "Test iznini kaldır", exact: true });
	if (!(await off.isVisible())) await chooser.locator("summary").filter({ hasText: "Agent ile oyun testi" }).click();
	await off.click();
	await id("timeline").locator('li[data-kind="test"]').waitFor({ state: "detached" });
	await checked();
	// Incoming work invalidates the prior acknowledgement. Stage and
	// remove a formatting change without touching the final source.
	await stage(after + "\n");
	await id("summary").and(find('[data-edits="2"]')).waitFor();
	assert(await enable.isDisabled());
	revision = await stage(after);
	await id("summary").and(find('[data-edits="3"]')).waitFor();
	await checked();
	await open();
	await consent.waitFor({ state: "hidden" });
	await open();
	await checked();
	const size = page.viewportSize();
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate(() => {
		Object.defineProperty(navigator, "languages", { value: ["en-GB"], configurable: true });
		window.dispatchEvent(new Event("languagechange"));
	});
	await find('dialog[open][aria-label="Project resources"]').waitFor();
	await open();
	await checked();
	assert(await id("details").evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
	await page.evaluate(() => {
		delete navigator.languages;
		window.dispatchEvent(new Event("languagechange"));
	});
	await chooser.waitFor();
	await page.setViewportSize(size);
	await open();
	await checked();
	await chooser.getByRole("button", { name: "Kapat", exact: true }).click();
	await click("İzni yönet");
	await open();
	await checked();
	// A repeating activation key may not confirm renewal.
	await consent.focus();
	await page.keyboard.down("Enter");
	try {
		if (await enable.isDisabled()) await consent.click();
		await enable.and(find(":enabled")).waitFor();
		await enable.focus();
		assert(await enable.evaluate((el) => document.activeElement === el));
		await page.keyboard.down("Enter");
	} finally {
		await page.keyboard.up("Enter");
	}
	await page.waitForTimeout(240);
	const prior = await project();
	assert(!prior.auto && !prior.testing.enabled);
	assert.equal(prior.task.renewals, 0);
	await enable.click();
	await id("summary").and(find('[data-renewals="1"]')).waitFor();
	await id("timeline").locator('li[data-kind="renew"]').waitFor();
	const next = await project();
	assert.equal(next.revision, revision);
	assert.equal(next.text, after);
	assert.equal(next.task.renewals, 1);
	assert(next.task.seconds > prior.task.seconds);
	assert(next.task.limitSeconds <= prior.task.limitSeconds);
	assert(!next.auto && !next.testing.enabled && !next.testing.visuals && !next.testing.remaining);
	assert.match((await submit(token)).error, /permission/);
	// Another explicit pair of grants before testing and writing.
	await chooser.getByText("Agent ile oyun testi · kapalı", { exact: true }).click();
	await click("3 oyun testine izin ver");
	await arm();
	const current = await project();
	assert(current.auto && current.auto !== token);
	assert.equal(current.testing.remaining, 3);
	assert.equal(current.task.renewals, 1);
	console.log(
		"PASS task: prior test marked old, draft retained, language/collapse/reopen clear consent, no grant replay, fresh opt-ins",
	);
	return current.auto;
}
