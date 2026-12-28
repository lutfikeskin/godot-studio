// Built-in bootstrap only. The port is returned by the opaque sandbox, not
// sent with wildcard-target project data from the signed-in parent.
(() => {
	const canvas = document.querySelector("#scene"),
		boot = document.querySelector("#boot");
	const channel = new MessageChannel();
	const link = channel.port1;
	const post = (packet) => link.postMessage({ ...packet, channel: "studio.1" });
	let callback,
		started = false,
		failed = false;
	function fail(detail) {
		if (failed) return;
		failed = true;
		// The parent owns localized error presentation, not the game frame.
		boot.hidden = true;
		post({ type: "failure", message: String(detail).slice(0, 350) });
	}
	let dragging = false;
	const cancelDrag = () => {
		if (canvas.hasAttribute("data-inspecting")) callback?.('{"op":"cancel"}');
	};
	window.StudioTransport = {
		bind(handler) {
			callback = handler;
			boot.hidden = true;
		},
		send(json) {
			if (failed) return;
			const packet = JSON.parse(json);
			if (packet?.type === "drag") dragging = packet.active === true;
			if (packet?.type === "scene") canvas.toggleAttribute("data-inspecting", packet.mode === "inspect");
			post(packet);
		},
	};
	// Godot cancels keydown. In Inspect let the browser handle Tab in either
	// direction; only Escape needs to return focus through the private port.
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
				link.postMessage("studio.escape");
			}
		},
		true,
	);
	canvas.addEventListener("pointerdown", (e) => {
		canvas.focus({ preventScroll: true });
		if (e.button <= 2 && canvas.hasAttribute("data-inspecting") && e.isTrusted)
			canvas.setPointerCapture(e.pointerId);
	});
	canvas.addEventListener("pointercancel", cancelDrag);
	canvas.addEventListener("pointerup", (e) => {
		if (!dragging && e.button !== 2) return;
		const rect = canvas.getBoundingClientRect();
		if (e.clientX < rect.left || e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom)
			cancelDrag();
	});
	canvas.addEventListener("contextmenu", (e) => e.preventDefault());
	canvas.addEventListener("webglcontextlost", () => fail("WebGL bağlantısı kesildi."));
	window.addEventListener("blur", () => callback?.('{"op":"blur"}'));
	window.addEventListener("focus", () => callback?.('{"op":"resume"}'));
	link.onmessage = ({ data }) => {
		if (!started && data?.op === "load") {
			started = true;
			const assets = new Map();
			for (const [file, bytes, mime] of [
				["stage.zip", data.zip, "application/zip"],
				["stage.wasm", data.wasm, "application/wasm"],
			])
				assets.set(file, URL.createObjectURL(new Blob([bytes], { type: mime })));
			globalThis.studioAsset = (name) => {
				if (!assets.has(name)) throw Error("Bu kaynak önizlemede kullanılamıyor.");
				return assets.get(name);
			};
			window.StudioTransport.token = data.token;
			const engine = new Engine({
				canvas,
				executable: "stage",
				mainPack: "stage.zip",
				focusCanvas: false,
				persistentPaths: [],
				canvasResizePolicy: 2,
				args: ["--audio-driver", "Dummy"],
				onExit: () => fail("Önizleme kapandı."),
                onPrintError: (line) => {
                    if(data.trial===true){
                        post({type:"diagnostic",message:String(line).slice(0,500)});
                        return;
                    }
                    console.error(line);
					if (/SCRIPT ERROR|Parse Error|Failed loading resource|Failed to load|Cannot open file/.test(line))
						fail("Önizleme: " + line);
				},
			});
			engine
				.startGame()
				.catch(fail)
				.finally(() => {
					for (const url of assets.values()) URL.revokeObjectURL(url);
				});
		} else if (callback && data?.channel === "host.1") {
			// A cross-origin frame takes keyboard focus only on a real canvas press.
			callback(JSON.stringify(data));
		}
	};
	window.parent.postMessage({ channel: "studio.port" }, "*", [channel.port2]);
})();
