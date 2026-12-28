import { strict as assert } from "node:assert";
import { serve } from "./serve.mjs";
import { launch } from "./browser.mjs";
const server = await serve();
const browser = await launch();
try {
	const page = await browser.newPage({ locale: "tr-TR", viewport: { width: 1440, height: 900 } });
	const errors = [];
	page.on("console", (m) => {
		if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text().slice(0, 220));
	});
	page.on("pageerror", (e) => errors.push(String(e)));
	await page.addInitScript(() => {
		window.log = [];
		window.metrics = [];
		window.addEventListener("message", (e) => {
			if (e.data.type === "scene") window.log.push(e.data);
			if (e.data.type === "metrics") window.metrics.push(e.data);
		});
	});
	const url = "http://127.0.0.1:" + server.address().port;
	const get = (tag) => page.locator('[data-testid="' + tag + '"]');
	const wait = (fn) => page.waitForFunction(fn, null, { timeout: 9000 });
	const button = (name) => page.getByRole("button", { name, exact: true });
	try {
		await page.goto(url);
		await page.waitForFunction(() => window.log.length > 0, null, { timeout: 20000 });
		await page.waitForTimeout(850);
		await page.screenshot({ path: ".cache/studio.png" });
		const frame = page.frameLocator("iframe");
		const canvas = frame.locator("canvas");
		const pressNode = async (id) => {
			const [x, y] = await page.evaluate((id) => window.log.at(-1).items.find((n) => n.id === id).screen, id);
			await canvas.click({ position: { x, y } });
			await page.waitForFunction((id) => window.log.at(-1).selected === id, id, { timeout: 4000 });
		};
		await page.locator('[data-toggle="/root/Relay/Portal"]').click();
		const branchPath = "/root/Relay/Portal/Barrier";
		await page.locator('[data-path="' + branchPath + '"]').click();
		await page.locator('[data-path="' + branchPath + '/Signal"]').click();
		await page.waitForFunction(() => window.log.at(-1).selected === "Portal/Barrier/Signal");
		assert(await page.getByLabel("X konumu").evaluate((el) => el.readOnly));
		await page.screenshot({ path: ".cache/tree-relay.png" });
		await page.locator('[data-ancestor="/root/Relay/Portal"]').click();
		await page.waitForFunction(() => window.log.at(-1).selected === "Portal");
		await page.getByLabel("Dalları topla").click();
		await pressNode("Beacon");
		await page.locator('[data-path="/root/Relay/Beacon/Crystal"]').waitFor();
		await page.locator('[data-toggle="/root/Relay/Beacon"]').click();
		assert.equal(await page.locator('[data-path="/root/Relay/Beacon/Crystal"]').count(), 0);
		await pressNode("Beacon");
		await page.locator('[data-path="/root/Relay/Beacon/Crystal"]').waitFor();
		assert.match(await get("inspector").innerText(), /Relay\/Beacon/);
		await button("Alıntıla").click();
		assert.match(await get("draft").innerText(), /Beacon/);
		assert.match(await get("draft").innerText(), /res:\/\/relay\.gd/);
		const input = page.getByLabel("X konumu");
		await input.fill("-2.5");
		await input.press("Enter");
		await wait(() => window.log.at(-1).items[1].position[0] === -2.5);
		assert.match(await get("draft").innerText(), /-3.2/);
		await button("Düzenlemeyi geri al").click();
		await wait(() => window.log.at(-1).items[1].position[0] === -3.2);
		const frozen = await get("draft").innerText();
		await input.fill("-3.20000001");
		await input.press("Enter");
		await page.waitForFunction(() => document.querySelector('[aria-label="X konumu"]').value === "-3.2");
		// Hold the next real pose response at the host boundary. Start the
		// following field before it arrives; never splice or submit a stale draft.
		await canvas.evaluate(() => {
            const send = window.StudioTransport.send;
            const pending = [];
            window.StudioTransport.send = (json) => {
                if (JSON.parse(json).type === "scene") pending.push(json);
                else send(json);
            };
            window.pendingPose = pending;
            window.releasePose = () => {
                window.StudioTransport.send = send;
                for(const json of pending) send(json);
            };
        });
		await get("rotation-1").fill("25");
		await get("rotation-1").press("Tab");
		await (await canvas.elementHandle()).ownerFrame().then(frame =>
			frame.waitForFunction(() => window.pendingPose.some(json=>JSON.parse(json).inspector?.pose?.rotation?.[1]>24),null,{timeout:6000}));
        await get("rotation-2").fill("2");
        await canvas.evaluate(() => window.releasePose());
		await wait(() => Math.abs(window.log.at(-1).inspector.pose.rotation[1] - 25) < 0.001);
		await page.locator('[data-testid=rotation-2][aria-invalid=true]').waitFor();
		assert.equal(await get("rotation-2").inputValue(), "2");
		await get("rotation-2").press("End");
		await page.keyboard.type("5");
		assert.equal(await get("rotation-2").inputValue(), "25");
		await get("rotation-2").press("Enter");
		assert.equal(await get("rotation-2").inputValue(), "0");
		await get("undo-move").click();
		await wait(() => !window.log.at(-1).undo);
		await page.locator('[data-path="/root/Relay/Beacon/Crystal"]').click();
		const hex = get("tint-hex");
		await hex.waitFor();
		const original = await hex.inputValue();
		assert.equal(await get("rotation-0").count(), 0, "demo part should remain transform-locked");
		// Test the native color input's event contract without opening an OS dialog.
		await get("tint-picker").evaluate((picker) => {
			picker.value = "#123456";
			picker.dispatchEvent(new Event("input", { bubbles: true }));
			picker.value = "#00ad76";
			picker.dispatchEvent(new Event("change", { bubbles: true }));
		});
		await wait(() => window.log.at(-1).inspector?.tint?.hex === "#00ad76");
		await get("undo-move").click();
		await page.waitForFunction((color) => {
			const state = window.log.at(-1);
			return !state.undo && state.inspector?.tint?.hex === color;
		}, original);
		assert.equal(await get("draft").innerText(), frozen);
		console.log("PASS demo angle, one tint receipt, locked child transform and unchanged reference");
		await canvas.click({ position: { x: 71, y: 34 } });
		await wait(() => window.log.at(-1).selected === "HUD/Objective");
		await page.screenshot({ path: ".cache/quoted.png" });
		await button("Alıntıla").click();
		assert.match(await get("draft").innerText(), /HUD\/Objective/);
		assert.match(await get("draft").innerText(), /Arayüz .* px/);
		await button("Alıntıyı kaldır").click();
        // The tip's animated parent must stay put in Inspect: a new frame
        // must not make an otherwise unchanged surface receipt stale.
        await page.locator('[data-path="/root/Relay/Beacon/Crystal"]').click();
        await page.locator('[data-path="/root/Relay/Beacon/Crystal/Tip"]').click();
        await hex.fill("#00ffaa");
        await hex.press("Enter");
        await get("changes-open").click();
        await get("changes-quote").click();
        await wait(()=>!!window.log.at(-1).changeRequest);
        assert.equal(await page.evaluate(()=>window.log.at(-1).changes.rows[0].stale),false);
        await get("draft").waitFor();
        const tip=await get("draft").innerText();
        assert.match(tip,/Crystal\/Tip/);
        for(const name of ["changes-open","changes-quote"])await get(name).click();
        await page.getByText(/Bu alıntı zaten önizlemede/).waitFor();
        assert.equal(await get("draft").innerText(),tip);
        await get("changes-open").click();
        await get("change-revert").focus();
        await page.keyboard.down("Enter");
        await get("changes-dialog").waitFor({state:"hidden"});
        assert(await get("undo-move").evaluate(el=>document.activeElement===el));
        await page.keyboard.down("Enter");
        await page.keyboard.up("Enter");
        await wait(()=>!window.log.at(-1).changes);
        assert.equal(await get("changes-open").count(),0);
        await button("Alıntıyı kaldır").click();
        console.log("PASS demo tip remains reviewable, duplicate warning, final revert returns focus without repeated activation");
		await pressNode("Courier");
		const location = await canvas.boundingBox();
		const x = location.x + location.width / 2,
			y = location.y + location.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down({ button: "middle" });
		await page.mouse.move(x + 98, y + 42, { steps: 8 });
		await page.mouse.up({ button: "middle" });
		await button("Gezgin").click();
		await page.waitForTimeout(100);
		const orbit = await page.evaluate(() => window.log.at(-1).items[2].screen);
		await page.mouse.move(x,y);
		await page.mouse.down({button:"right"});
		await page.keyboard.down("w");
		await page.waitForTimeout(430);
		await page.keyboard.up("w");
		await page.mouse.up({button:"right"});
		await page.waitForTimeout(200);
		await button("Gezgin").click();
		await page.waitForTimeout(150);
		const compare = await page.evaluate(() => {
			const first = window.log[0].items[2],
				last = window.log.at(-1).items[2];
			return { position: last.position, delta: Math.hypot(...last.screen.map((x, i) => x - first.screen[i])) };
		});
		assert.deepEqual(compare.position, [1.35, 0, 3]);
		assert(compare.delta > 12);
		const flight = await page.evaluate(()=>window.log.at(-1).items[2].screen);
		assert(Math.hypot(...flight.map((v,i)=>v-orbit[i]))>5,"RMB + W did not move the Inspect camera after orbit");
		console.log("inspect: selected 3D, 2D, quote, property edit, undo, orbit, camera-only movement", compare);
		await button("Play").click();
		await wait(() => window.log.at(-1).mode === "play");
		await page.keyboard.down("w");
		await page.waitForTimeout(650);
		await page.keyboard.up("w");
		await wait(() => window.log.at(-1).items[2].position[2] < 2.7);
		await page.waitForTimeout(260);
		const pos = await page.evaluate(() => window.log.at(-1).items[2].position);
		const note = page.getByLabel("Not", { exact: true });
		await note.click();
		await note.pressSequentially("wasd", { delay: 85 });
		await page.waitForTimeout(340);
		await button("Inspect").click();
		await wait(() => window.log.at(-1).mode === "inspect");
		assert.deepEqual(await page.evaluate(() => window.log.at(-1).items[2].position), pos);
		console.log("play: WASD moved actor, no reset on inspect, text focus isolated", pos);
		// Read runtime positions to decide the next input; never write to the scene.
		await button("Oyuncuyu sıfırla").click();
		await button("Play").click();
		await wait(() => window.log.at(-1).mode === "play");
		const walk = async (axis, target) => {
			const current = () => page.evaluate((i) => window.log.at(-1).items[2].position[i], axis);
			for (let step = 0; step < 8; step++) {
				const from = await current(),
					gap = target - from;
				if (Math.abs(gap) < 0.57) return;
				const key = axis === 0 ? (gap > 0 ? "d" : "a") : gap > 0 ? "s" : "w";
				await page.keyboard.down(key);
				await page.waitForTimeout(Math.min(950, Math.abs(gap) * 217));
				await page.keyboard.up(key);
				await page.waitForTimeout(280);
			}
			assert.fail("Unreachable: " + target + " at " + (await current()));
		};
		const target = async (id) =>
			page.evaluate((id) => window.log.at(-1).items.find((n) => n.id === id).position, id);
		const gate = await target("Portal"),
			beacon = await target("Beacon");
		await walk(0, gate[0]);
		await walk(2, gate[2] + 1.2);
		const gateAttempt = await page.evaluate(() => window.log.length);
		await page.keyboard.press("e");
		await page.waitForFunction((count) => window.log.length > count, gateAttempt, { timeout: 3000 });
		assert.deepEqual(await page.evaluate(() => [window.log.at(-1).powered, window.log.at(-1).opened]), [
			false,
			false,
		]);
		await walk(2, beacon[2]);
		await walk(0, beacon[0]);
		await wait(() => window.log.at(-1).powered);
		await walk(0, gate[0]);
		await walk(2, gate[2] + 1.2);
		await page.keyboard.press("e");
		await wait(() => window.log.at(-1).opened);
		await page.waitForTimeout(950);
		await note.fill("");
		await page.screenshot({ path: ".cache/completed.png" });
		console.log("playtest: gate initially blocked, crystal collected, gate opened with WASD + E only");
		console.log("Frame samples", await page.evaluate(() => window.metrics.slice(-3)));
		assert.deepEqual(errors, []);
		console.log("PASS");
	} catch (e) {
		console.log(
			"errors",
			errors.slice(0, 4),
			await page.evaluate(() =>
				window.log.slice(-3).map((m) => [m.mode, m.selected, m.items[2].position, m.items[1].screen]),
			),
		);
		await page.screenshot({ path: ".cache/error.png" });
		throw e;
	}
} finally {
	await browser.close();
	server.close();
}
