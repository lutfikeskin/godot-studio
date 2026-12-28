(() => {
	const canvas = document.querySelector("#scene");
	const status = document.querySelector("#boot");
	const post = (data) => window.parent.postMessage({ channel: "studio.1", ...data }, location.origin);
	let command;
	const fail = (err) => {
		// Studio presents the localized error. Keep a diagnostic for direct loads.
		status.hidden = window.parent !== window;
		status.textContent = String(err);
		post({ type: "failure", message: String(err) });
	};
	window.StudioTransport = {
		bind(handler) {
			command = handler;
			status.hidden = true;
		},
		send(payload) {
			const packet = JSON.parse(payload);
			if (packet?.type === "scene") canvas.toggleAttribute("data-inspecting", packet.mode === "inspect");
			post(packet);
		},
	};
	// As in isolated.js, preserve native Tab navigation only in Inspect.
	canvas.addEventListener(
		"keydown",
		(e) => {
			if (!e.isTrusted || e.isComposing || !canvas.hasAttribute("data-inspecting")) return;
			if (e.key === "Tab") e.stopImmediatePropagation();
			if (e.key === "Escape") {
				e.stopImmediatePropagation();
				e.preventDefault();
				window.parent.postMessage("studio.escape", location.origin);
			}
		},
		true,
	);
	window.addEventListener("message", (e) => {
		if (e.origin !== location.origin || e.source !== window.parent || e.data?.channel !== "host.1" || !command)
			return;
		if (e.data.op === "mode" && e.data.id === "play") canvas.focus({ preventScroll: true });
		command(JSON.stringify(e.data));
	});
	window.addEventListener("blur", () => command?.('{"op":"blur"}'));
	window.addEventListener("focus", () => command?.('{"op":"resume"}'));
	canvas.addEventListener("contextmenu", (e) => e.preventDefault());
	canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));
	canvas.addEventListener("webglcontextlost", () => fail("WebGL bağlantısı kesildi. Sahneyi yenileyin."));
	const paths = document.body.dataset.assets;
	const signed = paths ? JSON.parse(decodeURIComponent(paths)) : null;
	delete document.body.dataset.assets;
	globalThis.studioAsset = (name) => {
		if (!signed) return name;
		if (!Object.hasOwn(signed, name)) throw new Error("Bilinmeyen Godot kaynağı.");
		return signed[name];
	};
	const engine = new Engine({
		canvas,
		executable: "stage",
		mainPack: "stage.pck",
		canvasResizePolicy: 2,
		focusCanvas: false,
		onProgress: (got, total) => {
			if (total > 0) status.textContent = "Godot · " + Math.floor((100 * got) / total) + "%";
		},
		onExit: (code) => fail("Godot kapandı: " + code),
		onPrintError: (line) => console.error(line),
	});
	engine.startGame().catch(fail);
})();
