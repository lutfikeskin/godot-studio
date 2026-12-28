import assert from "node:assert/strict";

function inspectTheme(input) {
	const root = document.documentElement;
	const side = input.closest("aside");
	const studio = side.closest("section[aria-labelledby]");
	const get = (selector) => studio.querySelector(selector);
	const agent = get('[data-testid="agent-panel"]');
	const inspector = get('[data-testid="inspector"]');
	const row = get('[role="treeitem"][aria-selected="true"]');
	const node = row.querySelector('[data-node][aria-pressed="true"]');
	const trail = get('[aria-label="Seçili düğüm yolu"]');
	const field = input.closest("[data-density]");
	if (!field?.querySelector("button[data-icon-button]")) throw new Error("Missing Elanor search clear button");
	const stage = get("iframe").parentElement.parentElement;
	const header = get("header");
	const footer = get("footer");
	const tree = get('[role="tree"]');
	const toolbar = trail.parentElement;
	const areas = { root, studio, header, footer, side, inspector, field, tree, stage, toolbar };
	if (!agent.hidden) areas.agent = agent;
	for (const [name, area] of Object.entries(areas)) {
		const { left, right, width } = area.getBoundingClientRect();
		if ((area === root || area === studio) && area.scrollHeight > area.clientHeight + 1) {
			throw new Error(`${name} vertical overflow: ${area.scrollHeight}/${area.clientHeight}`);
		}
		if (!width || left < -1 || right > innerWidth + 1 || area.scrollWidth > area.clientWidth + 1) {
			throw new Error(
				`${name} overflow: ${left}..${right} of ${innerWidth}, ${area.scrollWidth}/${area.clientWidth}`,
			);
		}
	}

	// Resolve tokens outside Studio: CSSOM serializes oklch percentages
	// differently for custom properties and computed colors.
	const probe = document.createElement("span");
	const palette = {};
	function match(el, token, property = "color") {
		const key = `--semantic-color-${token}`;
		if (!getComputedStyle(root).getPropertyValue(key).trim()) throw new Error(`Missing Pi token ${key}`);
		probe.style.color = `var(${key})`;
		const expected = getComputedStyle(probe).color;
		const actual = getComputedStyle(el)[property];
		if (actual !== expected)
			throw new Error(`${el.tagName} ${property}: ${actual}, expected ${key} (${expected})`);
		palette[token] = expected;
	}
	probe.hidden = true;
	root.append(probe);
	try {
		for (const panel of [studio, side, agent]) match(panel, "background-canvas", "backgroundColor");
		for (const text of [studio, side, agent, input, inspector.querySelector("dd")]) match(text, "text-primary");
		match(inspector.querySelector("dt"), "text-secondary");
		match(toolbar, "background-surface", "backgroundColor");
		match(field, "background-fill-secondary", "backgroundColor");
		match(field, "focus-ring", "borderTopColor");
		match(node, "text-information");
		match(row, "background-fill-secondary-information", "backgroundColor");
	} finally {
		probe.remove();
	}
	const { value, selectionStart, selectionEnd, selectionDirection } = input;
	const current = trail.querySelector("[aria-current]").dataset.ancestor;
	return {
		palette,
		scheme: getComputedStyle(root).colorScheme,
		focus: [document.activeElement === input, value, selectionStart, selectionEnd, selectionDirection],
		selection: [node.dataset.path, inspector.querySelector("dd").textContent, current],
		agentHidden: agent.hidden,
	};
}

// Check both sides of the opaque iframe, including wrappers that could tint it.
function checkImage(element) {
	if (!element.isConnected) throw new Error(`Lost ${element.tagName} during theme switch`);
	for (let el = element; el; el = el.parentElement) {
		const style = getComputedStyle(el);
		if (
			style.filter !== "none" ||
			style.backdropFilter !== "none" ||
			style.mixBlendMode !== "normal" ||
			style.opacity !== "1"
		)
			throw new Error(`Color effect on ${el.tagName} ${el.className}`);
	}
}

// The real, paused map.tscn has a fixed teal Handle at (160,100). Sample
// inside it, off the selection ring, from the composited browser output.
async function handlePixel(page, png) {
	return page.evaluate(async (raw) => {
		const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
		const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
		const ctx = new OffscreenCanvas(1, 1).getContext("2d");
		const { width, height } = bitmap;
		const scale = Math.min(width / 640, height / 360);
		ctx.drawImage(bitmap, -Math.round(width / 2 - 180 * scale), -Math.round(height / 2 - 80 * scale));
		bitmap.close();
		return [...ctx.getImageData(0, 0, 1, 1).data];
	}, png.toString("base64"));
}

// Called by project-test on its disposable owner, just after picking TideSwitch
// in Inspect. Change only this page, not Pi preferences or browser storage.
export async function checkTheme({ page, click, find }) {
	const originalSize = page.viewportSize();
	const html = find("html");
	const originalScheme = await html.getAttribute("data-color-scheme");
	const setScheme = (scheme) =>
		html.evaluate((el, value) => {
			if (value === null) delete el.dataset.colorScheme;
			else el.dataset.colorScheme = value; // Pi chrome's AppearanceHold
		}, scheme);
	// Keep the original nodes: locators would also match replacements after a remount.
	const search = find('input[aria-label="Nesne ara"]');
	const input = await search.elementHandle();
	const viewport = find('iframe[title^="Godot ·"]');
	const frame = await viewport.elementHandle();
	const canvas = await viewport.contentFrame().locator("#scene[data-inspecting]").elementHandle();
	const target = "/root/Harbor/Dock/TideSwitch";
	const selectText = () =>
		input.evaluate((el) => {
			el.focus();
			el.setSelectionRange(1, 3, "backward");
		});
	const sample = async (scheme, label = scheme, compact = false) => {
		await setScheme(scheme);
		await page.screenshot({ path: `.cache/pi-theme-${label}.png`, animations: "disabled" });
		const state = await input.evaluate(inspectTheme);
		const { palette } = state;
		assert.equal(state.scheme, scheme);
		assert.deepEqual(state.focus, [true, "Tide", 1, 3, "backward"], label);
		assert.deepEqual(state.selection, [target, target, target], label);
		assert.equal(state.agentHidden, compact);
		await frame.evaluate(checkImage);
		await canvas.evaluate(checkImage);
		const bounds = await frame.boundingBox();
		assert(bounds?.width > 200 && bounds.height > 100);
		// Compare the whole paused game, excluding fractional iframe edges.
		// Compact Inspector is an intentional overlay, so there check CSS only.
		const { x, y, width, height } = bounds;
		const clip = {
			x: Math.ceil(x) + 2,
			y: Math.ceil(y) + 2,
			width: Math.floor(width) - 4,
			height: Math.floor(height) - 4,
		};
		const image = compact ? null : await page.screenshot({ clip });
		return { palette, bounds, image };
	};

	try {
		await search.focus();
		const path = "/root/" + "LongName/".repeat(24) + "TideSwitch";
		await page.keyboard.insertText(path);
		assert.equal(await search.inputValue(), path);
		await search.press("Escape");
		assert.equal(await search.inputValue(), "");
		await search.fill("Tide");
		await find('[role="tree"][data-size="3"]').waitFor();
		await selectText();
		const light = await sample("light");
		const pixel = await handlePixel(page, light.image);
		assert(
			pixel.every((v, i) => Math.abs(v - [51, 204, 179, 255][i]) < 4),
			`Handle: ${pixel}`,
		);
		const dark = await sample("dark");
		for (const key of ["background-canvas", "background-surface", "text-primary", "text-secondary"]) {
			assert.notEqual(light.palette[key], dark.palette[key], key);
		}
		assert.deepEqual(dark.bounds, light.bounds);
		assert(dark.image.equals(light.image), "Pi scheme change recolored the game");

		// Core Pi has a scheme preference, not an accent picker. Simulate a
		// palette plugin by remapping just the host information and focus tokens.
		const accent = await html.evaluateHandle(({ style }) => {
			const info = "--semantic-color-text-information";
			const fill = "--semantic-color-background-fill-secondary-information";
			const ring = "--semantic-color-focus-ring";
			const before = [info, fill, ring].map((key) => [
				key,
				style.getPropertyValue(key),
				style.getPropertyPriority(key),
			]);
			style.setProperty(info, "var(--semantic-color-text-positive)");
			style.setProperty(fill, "var(--semantic-color-background-fill-secondary-positive)");
			style.setProperty(ring, "var(--semantic-color-focus-ring-positive)");
			return () => {
				for (const [key, value, priority] of before) style.setProperty(key, value, priority);
			};
		});
		try {
			const changed = await sample("dark", "accent");
			for (const key of ["text-information", "background-fill-secondary-information", "focus-ring"]) {
				assert.notEqual(changed.palette[key], dark.palette[key], key);
			}
			assert.deepEqual(changed.bounds, light.bounds);
			assert(changed.image.equals(light.image), "Accent change recolored the game");
		} finally {
			await accent.evaluate((restore) => restore());
			await accent.dispose();
		}

		await click("Agent paneli");
		await page.setViewportSize({ width: 390, height: 844 });
		await find("[inert] iframe").waitFor({ state: "attached" });
		await selectText();
		const narrow = await sample("dark", "compact-dark", true);
		const day = await sample("light", "compact-light", true);
		assert.deepEqual(narrow.bounds, day.bounds);
		assert.deepEqual(narrow.palette, dark.palette);
		assert.deepEqual(day.palette, light.palette);

		// The drawer precedes its trigger in tab order. Keyboard users must
		// enter it on open and return to the trigger on dismissal.
		await click("Inspector paneli");
		await find("[inert] iframe").waitFor({ state: "detached" });
		const toggle = page.getByTestId("assets-toggle");
		const assets = page.getByTestId("asset-search");
		await toggle.press("Enter");
		await assets.waitFor();
		assert(await assets.evaluate((el) => el === document.activeElement));
		const longKey = "resources/".repeat(22) + "final.tscn";
		assert.equal(longKey.length, 230);
		await page.keyboard.insertText(longKey);
		assert.equal(await assets.inputValue(), longKey);
		await page.keyboard.press("Escape");
		assert.equal(await assets.inputValue(), "");
		await page.keyboard.press("Escape");
		await assets.waitFor({ state: "detached" });
		assert(await toggle.evaluate((el) => el === document.activeElement));
		await click("Inspector paneli");
		await find("[inert] iframe").waitFor({ state: "attached" });
		// Reopening Inspector starts a new tree filter; test the clear control.
		await search.fill("Tide");
		console.log("PASS untruncated path queries, keyboard entry, clear and focus return in compact Assets");
	} finally {
		await setScheme(originalScheme);
		await page.setViewportSize(originalSize);
		await Promise.all([input.dispose(), frame.dispose(), canvas.dispose()]);
	}
	await click("Aramayı temizle");
	assert(await search.evaluate((el) => document.activeElement === el && el.value === ""));
	await click("Agent paneli");
	await find('[data-testid="agent-panel"]').waitFor();
	console.log(
		"PASS Pi light/dark + local accent, compact layout, focused selection and unfiltered Godot viewport",
	);
}
