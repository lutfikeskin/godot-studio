import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";

it("mounts the studio on a test Pi and quotes a running node without sending", async () => {
	const page = await openPage(
		{
			as: owner,
			plugins: [process.env.STUDIO_TEST_PLUGIN ?? `${process.cwd()}/roam`],
			viewport: DESKTOP,
			allowWarnings: "Godot WebGL engine diagnostics",
		},
		BACKGROUND_CONTEXT,
	);
	const ui = page.browser;
	async function expect(expression: string) {
		for (let i = 0; i < 45; i++) {
			if (await ui.evaluate<boolean>(expression)) return;
			await new Promise((r) => setTimeout(r, 260));
		}
		throw Error(`${expression} not seen: ${await ui.evaluate("document.body.innerText.slice(-500)")}`);
	}
	try {
		await page.open("/");
		// Ordinary subresource requests have no Pi sign-in. The UI obtains a one-use URL.
		for (const file of ["frame.html", "stage.wasm", "stage.pck"]) {
			assert.equal(await ui.evaluate(`fetch("/godot-studio-lab/v1/${file}").then(r=>r.status)`), 401);
		}
		await ui.evaluate(
			'window.samples=[]; window.addEventListener("message",e=>{if(e.data?.channel==="studio.1"&&e.data?.type==="metrics")window.samples.push([e.data.fps,e.data.p95])})',
		);
		const tile = 'Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Godot Studio"))';
		await expect(`!!(${tile})`);
		await ui.evaluate(`${tile}.click()`);
		await expect('location.search.includes("lutfy.godot.app")');
		await expect('!!document.querySelector("[data-demo]")');
		await ui.screenshot(".cache/projects.png");
		await ui.click("[data-demo]");
		await expect('document.querySelector("[data-node=Beacon]") !== null');
		assert.equal(await ui.evaluate('fetch(document.querySelector("iframe").src).then(r=>r.status)'), 401);
		await ui.click('[data-node="Beacon"]');
		await expect('document.querySelector("[data-testid=inspector]")?.innerText.includes("/Relay/Beacon")');
		assert.equal(
			await ui.evaluate(
				'Array.from(document.querySelectorAll("[contenteditable=true], textarea")).some(el=>(el.innerText || el.value || "").includes("/Relay/Beacon"))',
			),
			false,
		);
		await ui.evaluate(
			'Array.from(document.querySelectorAll("[data-testid=inspector] button")).find(b=>["Alıntıla","Quote"].includes(b.textContent.trim())).click()',
		);
		await expect('!!document.querySelector("[data-testid=quote-preview]")');
		assert.equal(
			await ui.evaluate('document.querySelector("[data-testid=quote-preview]").innerText.includes("/Relay/Beacon")'),
			true,
		);
		await ui.click("[data-add-quote]");
		await expect(
			'Array.from(document.querySelectorAll("[contenteditable=true], textarea")).some(el=>(el.innerText || el.value || "").includes("/Relay/Beacon"))',
		);
		await expect("window.samples.length>=6");
		console.log("Pi sample (incl. startup)", await ui.evaluate("window.samples.slice(0,6)"));
		console.log(
			"Pi renderer",
			await ui.evaluate(
				`(() => {const win=document.querySelector('iframe').contentWindow; const canvas=win.document.querySelector("canvas"); const gl=canvas.getContext("webgl2");const ext=gl.getExtension("WEBGL_debug_renderer_info");return[canvas.width,canvas.height,ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)]})()`,
			),
		);
		assert.equal(await ui.evaluate('!!document.querySelector("iframe")'), true);
		assert.equal(await ui.evaluate('document.body.innerText.includes("in this workspace.")'), false);
		await ui.screenshot(".cache/roam.png");
		// Create an empty workspace on the throwaway Pi, with no provider and no sends.
		const path = await page.server.host.root(async (ctx) => {
			const store = await thingsStore(page.server.host, ctx);
			const session = await store.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: store.pi,
					name: "Relay inspector",
					input: { location: null },
					by: { kind: "person", person: page.as.person },
				},
				ctx,
			);
			return `/w/${store.pi}/${session}?app=lutfy.godot.app`;
		}, BACKGROUND_CONTEXT);
		await page.open(path);
		await expect(
			'!!document.querySelector("[data-node=Portal]") && !!document.querySelector("[contenteditable=true], textarea")',
		);
		const fields =
			'Array.from(document.querySelectorAll("[contenteditable=true], textarea")).map(el=>el.innerText || el.value || "").join(" ")';
		assert.equal(await ui.evaluate(`${fields}.includes("/Relay/Beacon")`), false);
		await ui.click('[data-node="Portal"]');
		await expect('document.querySelector("[data-testid=inspector]")?.innerText.includes("res://gate.gd")');
		await ui.evaluate(
			'Array.from(document.querySelectorAll("[data-testid=inspector] button")).find(b=>["Alıntıla","Quote"].includes(b.textContent.trim())).click()',
		);
		await expect('!!document.querySelector("[data-testid=quote-preview]")');
		assert.equal(await ui.evaluate(`${fields}.includes("res://gate.gd")`), false);
		await ui.click("[data-add-quote]");
		await expect(`${fields}.includes("res://gate.gd")`);
		assert.equal(await ui.evaluate("location.pathname+location.search"), path);
		console.log("SessionFrame: no draft crossed from Home; the selected portal is in the session draft");
	} finally {
		await ui.screenshot(".cache/session.png").catch(() => {});
		await page.close(BACKGROUND_CONTEXT);
	}
});
