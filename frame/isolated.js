// Built-in bootstrap only. The port is returned by the opaque sandbox, not
// sent with wildcard-target project data from the signed-in parent.
(() => {
	// The stock Web loader otherwise imports dropped OS files into the
	// game's virtual filesystem. Only Studio's owner UI may receive files.
	for (const type of ["dragenter", "dragover", "dragleave", "drop"]) {
		window.addEventListener(type, (event) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
		}, true);
	}
	// The single-threaded Web build's Dummy backend does not advance its
	// audio clock. Drive the real Godot stream mixer at buffer cadence. No
	// real-time browser AudioContext, media device, output or PCM message.
	function silentOutput(options) {
		const sampleRate = options.sampleRate || 44100;
		const graph = new OfflineAudioContext(2, 128, sampleRate);
		const started = performance.now();
		let pump;
		const stop = () => {
			clearTimeout(pump);
			pump = undefined;
		};
		// A persisted page is frozen, not discarded. Its timers resume with it.
		const hide = (event) => {
			if (!event.persisted) stop();
		};
		window.addEventListener("pagehide", hide);
		const output = {
			sampleRate,
			state: "running",
			get currentTime() {
				return (performance.now() - started) / 1000;
			},
			destination: graph.destination,
			createGain: () => graph.createGain(),
			createChannelMerger: (n) => graph.createChannelMerger(n),
			createChannelSplitter: (n) => graph.createChannelSplitter(n),
			createBuffer: (...args) => graph.createBuffer(...args),
			createScriptProcessor(frames, inputs, channels) {
				const bufferSize = frames || 2048;
				if (bufferSize < 256 || bufferSize > 16384 || channels !== 2 || inputs !== 2)
					throw Error("Invalid audio format");
				const event = {
					inputBuffer: graph.createBuffer(2, bufferSize, sampleRate),
					outputBuffer: graph.createBuffer(2, bufferSize, sampleRate),
				};
				const ms = (bufferSize * 1000) / sampleRate;
				const node = {
					bufferSize,
					connect() {
						stop();
						let next = performance.now() + ms;
						const step = () => {
							if (!pump) return;
							next = Math.max(performance.now(), next + ms);
							pump = setTimeout(step, next - performance.now());
							try {
								node.onaudioprocess(event);
							} catch (error) {
								stop();
								fail(error);
							}
						};
						pump = setTimeout(step, ms);
					},
					disconnect: stop,
				};
				return node;
			},
			async close() {
				stop();
				window.removeEventListener("pagehide", hide);
				output.state = "closed";
			},
		};
		return output;
	}
	silentOutput.rejectSample = () => fail("Ses için Sample değil Stream oynatmayı seçin.");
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
		if (e.button <= 2 && canvas.hasAttribute("data-inspecting") && e.isTrusted) canvas.setPointerCapture(e.pointerId);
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
			if (data.mix === true) {
				if (globalThis.studioStreamAdapter !== 1 || typeof OfflineAudioContext !== "function") {
					for (const url of assets.values()) URL.revokeObjectURL(url);
					return fail("Sessiz ses çıkışı kullanılamıyor.");
				}
				globalThis.studioSilentOutput = silentOutput;
			}
			window.StudioTransport.token = data.token;
			const engine = new Engine({
				canvas,
				executable: "stage",
				mainPack: "stage.zip",
				focusCanvas: false,
				persistentPaths: [],
				canvasResizePolicy: 2,
				args: ["--audio-driver", data.mix === true ? "ScriptProcessor" : "Dummy"],
				onExit: () => fail("Önizleme kapandı."),
				onPrintError: (line) => {
					if (data.trial === true) {
						post({ type: "diagnostic", message: String(line).slice(0, 500) });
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
