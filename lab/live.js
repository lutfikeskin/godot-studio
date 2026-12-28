// Local, trusted Relay Point runner only. Inputs are canvas-relative. Never
// send global keystrokes or use desktop mouse injection.
(() => {
	const canvas = document.querySelector("#scene");
	const status = document.querySelector("#boot");
	const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
	const post = (data) => parent.postMessage({ ...data, channel: "studio.1" }, location.origin);
	const fail = (message) => {
		status.hidden = window.parent !== window;
		status.textContent = message;
		post({ type: "failure", message });
	};
	if (typeof VideoDecoder === "undefined") {
		fail("WebCodecs desteği gerekiyor.");
		return;
	}
	const socket = new WebSocket("ws://" + location.host + "/play");
	socket.binaryType = "arraybuffer";
	const send = (obj) => {
		if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(obj));
	};
	const data = { count: 0, bytes: 0, skips: 0, peakQueue: 0, method: "", engineFps: 0, marks: [] };
	window.lab = data;
	let pts = 0,
		intervalStart,
		waitingForKey = true,
		frames = [],
		last;
	const decoder = new VideoDecoder({
		error: (err) => fail("VideoDecoder: " + err.message),
		output: (frame) => {
			try {
				if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
					canvas.width = frame.displayWidth;
					canvas.height = frame.displayHeight;
				}
				ctx.drawImage(frame, 0, 0);
				status.hidden = true;
				const now = performance.now();
				data.count++;
				if (data.measure) {
					const luminance = ctx.getImageData(canvas.width - 18, 18, 1, 1).data[0];
					if ((data.measure.white && luminance > 205) || (!data.measure.white && luminance < 47)) {
						data.marks.push(performance.now() - data.measure.start);
						data.measure = null;
					}
				}
				if (!intervalStart) intervalStart = now;
				if (last) frames.push(now - last);
				last = now;
				if (now - intervalStart >= 1000) {
					const fps = Math.round((frames.length * 1000) / (now - intervalStart));
					const p95 = frames.sort((a, b) => a - b)[Math.ceil(0.95 * frames.length) - 1];
					post({ type: "metrics", fps, p95: +p95.toFixed(1), engine: data.engineFps });
					intervalStart = now;
					frames = [];
				}
			} finally {
				frame.close();
			}
		},
	});
	socket.onmessage = (e) => {
		if (typeof e.data === "string") {
			const msg = JSON.parse(e.data);
			if (msg.type === "scene") post(msg);
			if (msg.type === "metrics") data.engineFps = msg.fps;
			if (msg.type === "failure") fail(msg.message);
			return;
		}
		const bytes = new Uint8Array(e.data),
			kind = bytes[0],
			payload = bytes.subarray(5);
		data.bytes += bytes.length;
		if (kind === 0) {
			const profile = Array.from(payload.subarray(1, 4), (b) => b.toString(16).padStart(2, "0")).join("");
			data.method = "avc1." + profile;
			data.config = payload;
			decoder.configure({
				codec: data.method,
				description: payload,
				optimizeForLatency: true,
				hardwareAcceleration: "prefer-hardware",
			});
			waitingForKey = true;
			return;
		}
		if (decoder.state !== "configured") return;
		data.peakQueue = Math.max(data.peakQueue, decoder.decodeQueueSize);
		if (decoder.decodeQueueSize > 24) {
			decoder.reset();
			decoder.configure({
				codec: data.method,
				description: data.config,
				optimizeForLatency: true,
				hardwareAcceleration: "prefer-hardware",
			});
			waitingForKey = true;
		}
		if (kind === 1) waitingForKey = false;
		if (waitingForKey) {
			data.skips++;
			return;
		}
		pts = Math.max(pts + 1, new DataView(e.data).getUint32(1) * 1000);
		decoder.decode(new EncodedVideoChunk({ type: kind === 1 ? "key" : "delta", timestamp: pts, data: payload }));
	};
	socket.onclose = () => fail("Yerel deney bağlantısı kapandı.");
	window.addEventListener("pagehide", () => {
		socket.close();
		if (decoder.state !== "closed") decoder.close();
	});
	window.addEventListener("message", (e) => {
		if (e.source !== parent || e.origin !== location.origin || e.data?.channel !== "host.1") return;
		if (e.data.op === "mode") canvas.focus({ preventScroll: true });
		send(e.data);
	});
	window.addEventListener("focus", () => send({ op: "resume" }));
	window.addEventListener("blur", () => send({ op: "blur" }));
	for (const name of ["keydown", "keyup"])
		canvas.addEventListener(name, (e) => {
			if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
                e.preventDefault();
                if (!e.repeat && e.type === "keydown") send({op: e.shiftKey ? "redo" : "undo"});
                return;
            }
            if (
				e.repeat ||
				e.ctrlKey ||
				e.metaKey ||
				e.altKey ||
				!["KeyW", "KeyA", "KeyS", "KeyD", "KeyE", "KeyQ", "KeyF", "Escape"].includes(e.code)
			)
				return;
			e.preventDefault();
			send({ op: "key", code: e.code, down: e.type === "keydown" });
		});
	function point(e) {
		const rect = canvas.getBoundingClientRect();
		return {
			x: ((e.clientX - rect.left) * canvas.width) / rect.width,
			y: ((e.clientY - rect.top) * canvas.height) / rect.height,
		};
	}
	canvas.addEventListener("contextmenu", (e) => e.preventDefault());
	for (const name of ["pointerdown", "pointerup"])
		canvas.addEventListener(name, (e) => {
			if (e.button > 2) return;
			if (e.type === "pointerdown") {
				if (typeof data.nextWhite === "boolean" && e.button === 0) {
					data.measure = { white: data.nextWhite, start: performance.now() };
					delete data.nextWhite;
				}
				canvas.setPointerCapture(e.pointerId);
				canvas.focus({ preventScroll: true });
				send({ op: "resume" });
			}
			send({ op: "mouse", button: e.button, down: e.type === "pointerdown", snap:e.ctrlKey || e.metaKey, shift:e.shiftKey, ...point(e) });
		});
	canvas.addEventListener("pointermove", (e) => {
		if (!(e.buttons & 7)) return;
		send({
			op: "motion",
			...point(e),
			buttons: e.buttons,
			dx: (e.movementX * canvas.width) / canvas.clientWidth,
			dy: (e.movementY * canvas.height) / canvas.clientHeight,
			shift: e.shiftKey,
			snap: e.ctrlKey || e.metaKey,
		});
	});
	canvas.addEventListener("pointercancel", () => send({ op: "blur" }));
	canvas.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			const button = e.deltaY < 0 ? 3 : 4;
			for (const down of [true, false]) send({ op: "mouse", button, down, ...point(e) });
		},
		{ passive: false },
	);
})();
