(() => {
	const canvas = document.querySelector("#scene");
	const status = document.querySelector("#boot");
	const post = (data) => window.parent.postMessage({ channel: "studio.1", ...data }, location.origin);
	let command;
	const fail = (err) => {
		status.hidden = false;
		status.textContent = String(err);
		post({ type: "failure", message: String(err) });
	};
	window.StudioTransport = {
		bind(handler) {
			command = handler;
			status.hidden = true;
		},
		send(payload) {
			post(JSON.parse(payload));
		},
	};
	window.addEventListener("message", (e) => {
		if (e.origin !== location.origin || e.source !== window.parent || e.data?.channel !== "host.1" || !command)
			return;
		if (e.data.op === "mode") canvas.focus({ preventScroll: true });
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
			if (total > 0) status.textContent = "Godot yükleniyor · %" + Math.floor((100 * got) / total);
		},
		onExit: (code) => fail("Godot kapandı: " + code),
		onPrintError: (line) => console.error(line),
	});
	engine.startGame().catch(fail);
})();
