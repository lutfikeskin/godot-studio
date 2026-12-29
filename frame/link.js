(() => {
	// The stock Web loader otherwise imports dropped OS files into the
	// game's virtual filesystem. Only Studio's owner UI may receive files.
	for (const type of ["dragenter", "dragover", "dragleave", "drop"]) {
		window.addEventListener(
			type,
			(event) => {
				event.preventDefault();
				event.stopImmediatePropagation();
				if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
			},
			true,
		);
	}
	const canvas = document.querySelector("#scene");
	const status = document.querySelector("#boot");
	const post = (data) => window.parent.postMessage({ channel: "studio.1", ...data }, location.origin);
	let command;
	let failed = false;
	const fail = (err) => {
		if (failed) return;
		failed = true;
		// Studio presents the localized error. Keep a diagnostic for direct loads.
		status.hidden = window.parent !== window;
		status.textContent = String(err);
		post({ type: "failure", message: String(err) });
	};
	let dragging = false;
	const cancelDrag = () => {
		if (canvas.hasAttribute("data-inspecting")) command?.('{"op":"cancel"}');
	};
	window.StudioTransport = {
		bind(handler) {
			command = handler;
			status.hidden = true;
		},
		send(payload) {
			const packet = JSON.parse(payload);
			if (packet?.type === "drag") dragging = packet.active === true;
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
			if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) e.preventDefault();
			if (e.key === "Escape") {
				e.stopImmediatePropagation();
				e.preventDefault();
				if (e.repeat) return;
				if (dragging) return cancelDrag();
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
	canvas.addEventListener("pointerdown", (e) => {
		canvas.focus({ preventScroll: true });
		if (e.button <= 2 && canvas.hasAttribute("data-inspecting") && e.isTrusted) canvas.setPointerCapture(e.pointerId);
	});
	canvas.addEventListener("pointercancel", cancelDrag);
	canvas.addEventListener("pointerup", (e) => {
		if (!dragging && e.button !== 2) return;
		const rect = canvas.getBoundingClientRect();
		if (e.clientX < rect.left || e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom)
			cancelDrag();
	});
	canvas.addEventListener("webglcontextlost", () => fail("WebGL bağlantısı kesildi. Sahneyi yenileyin."));
	const paths = document.body.dataset.assets;
	const signed = paths ? JSON.parse(decodeURIComponent(paths)) : null;
	delete document.body.dataset.assets;
	globalThis.studioAsset = (name) => {
		if (!signed) return name;
		if (!Object.hasOwn(signed, name)) throw new Error("Bilinmeyen Godot kaynağı.");
		return signed[name];
	};
	// Relay Point needs neither a persistent filesystem nor extra permissions.
	// Don't forward browser exceptions: they can contain a signed resource URL.
	const downloadFailure = () => fail("Relay Point dosyaları indirilemedi. Bağlantını kontrol edip tekrar dene.");
	const wasmFailure = () => fail("WebAssembly başlatılamadı. Relay Point’i güncel bir tarayıcıda açmayı dene.");
	if (typeof Engine !== "function") return fail("Godot yükleyicisi açılamadı. Sayfayı yenile.");
	if (typeof WebAssembly !== "object") return wasmFailure();
	if (!Engine.isWebGLAvailable(2))
		return fail("WebGL 2 kullanılamıyor. Donanım hızlandırmalı bir tarayıcıda açmayı dene.");
	let phase = "download";
	let mib = 0;
	const progress = () => post({ type: "relayBoot", phase, mib });
	progress();
	globalThis.studioRelayBoot = {
		signed: !!signed,
		downloadFailure,
		async instantiate(response, imports) {
			// A WebView can expose streaming but reject this response. Keep
			// the other branch of the same request, never reuse the signed URL.
			if (typeof WebAssembly.instantiateStreaming === "function") {
				let stream;
				try {
					stream = response.clone();
					const result = await WebAssembly.instantiateStreaming(stream, imports);
					void response.body?.cancel().catch(() => {});
					return result;
				} catch (err) {
					if (stream?.body && !stream.body.locked) void stream.body.cancel().catch(() => {});
					// Don't replay a module's failed link or start function.
					if (!(err instanceof TypeError)) throw err;
				}
			}
			phase = "buffer";
			progress();
			let bytes;
			try {
				bytes = await response.arrayBuffer();
			} catch {
				downloadFailure();
				throw Error("Interrupted download");
			}
			return WebAssembly.instantiate(bytes, imports);
		},
		failed: wasmFailure,
	};
	const engine = new Engine({
		canvas,
		executable: "stage",
		mainPack: "stage.pck",
		canvasResizePolicy: 2,
		focusCanvas: false,
		persistentPaths: [],
		onProgress: (got) => {
			const received = Math.floor(got / 1048576);
			if (received <= mib) return;
			mib = received;
			progress();
		},
		onExit: (code) => fail("Godot kapandı: " + code),
		onPrintError: (line) => console.error(line),
	});
	engine.startGame().catch(() => fail("Relay Point başlatılamadı. Tekrar dene."));
})();
