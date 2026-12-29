import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx, withTicks } from "@earendil-works/pi-roam/v1";
import { FrameKind } from "../roam/frame-access.ts";

// Enter with an approved script and Review on. Keep the original worker's
// reference and exact target across UI changes, including while away from its
// session. Restore the approvals for the proposal/apply/undo checks that follow.
export async function checkFrameGrants({ page, click, pi, session, thing, at }) {
	const access = page.locator("[data-agent-access]");
	const selector = page.locator('[aria-label="Proje oturumu"]');
	const review = page.getByTestId("review-bar");
	await pi.host.root(
		async (c) => {
			const ref = withTicks(await c.get(FrameKind.contract, { workspace: session, thing }), "use");
			const tree = await ref.tree({ at }, c);
			assert(tree.available);
			const { run, frame, nodes } = JSON.parse(tree.data);
			const target = { run, frame, id: nodes[0].id };
			const reads = async () => {
				assert(await ref.reviewing({}, c), "leaving a view must not unlock Review");
				return {
					tree: (await ref.tree({ at }, c)).available,
					inspect: (await ref.inspect({ at, target }, c)).available,
					source: (await ref.source({ at, target }, c)).available,
				};
			};
			const approved = { tree: true, inspect: true, source: true };
			const closed = { tree: false, inspect: false, source: false };
			const leave = async (button) => {
				await click(button);
				await access.waitFor({ state: "detached" });
				// Allow a browser/server round trip, not Pi's 30 s hold cache.
				const until = Date.now() + 1000;
				let got = await reads();
				while ((got.tree || got.inspect || got.source) && Date.now() < until) {
					await delay(25);
					got = await reads();
				}
				assert.deepEqual(got, closed, `worker still has access after ${button}`);
			};
			const regrant = async () => {
				await review.waitFor();
				await access.locator("summary").click();
				assert.deepEqual(await reads(), closed, "returning to Inspect restored access");
				await click("Kareyi paylaş · 2 dk");
				await click("GDScript’i önizle");
				await page.getByTestId("script-preview").waitFor();
				assert.deepEqual(await reads(), { ...approved, source: false }, "a regrant must not restore source");
				await click("Bu kodu agent ile paylaş");
				await page.getByTestId("script-shared").waitFor({ state: "attached" });
				assert.deepEqual(await reads(), approved);
			};
			assert.deepEqual(await reads(), approved);
			await leave("Play");
			await click("Inspect");
			await regrant();
			await page.getByTestId("session-switch").click();
			await leave("Yeni oturum");
			assert.equal(await selector.inputValue(), "");
			await page.getByTestId("session-switch").click();
			await selector.selectOption(session);
			await regrant();
		},
		ctx,
		{ principal: { kind: "worker", session } },
	);
	console.log("PASS Play and session switch revoke frame + script, Review stays locked, regrant needs fresh consent");
}
