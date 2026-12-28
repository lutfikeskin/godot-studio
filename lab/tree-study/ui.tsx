// Benchmark host, not a Studio facet. Only the synthetic pack can connect.
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { NodeTree } from "./reference/node-tree.tsx";
import { decode } from "../../roam/protocol.ts";
import { hierarchy } from "./reference/hierarchy.ts";

const now = () => performance.now();
const raf = () => new Promise<number>((resolve) => requestAnimationFrame(() => resolve(now())));
const assert = (ok: unknown, label: string) => {
	if (!ok) throw Error(label);
};
const blank = () => {};
const pane = document.getElementById("target")!;
function mount() {
	const node = document.createElement("div");
	node.style.cssText = "display:inline-block; vertical-align:top; width:280px;height:94px;overflow:auto";
	pane.append(node);
	const root = createRoot(node);
	return {
		show(tree, selected) {
			flushSync(() =>
				root.render(<NodeTree tree={tree} playing={false} selected={selected} select={blank} pick={0} />),
			);
			void node.offsetHeight;
		},
		count: () => node.querySelectorAll("[role=treeitem]").length,
		selected: () => node.querySelector("[data-node][aria-pressed=true]")?.getAttribute("data-path"),
	};
}
const groups = {
	full: mount(),
	noSort: mount(),
	slice: mount(),
	fullWindow: mount(),
	detailWide: mount(),
	jump: mount(),
	detail: mount(),
};
function asTree(page) {
	const base = "/root/StudyScene";
	return hierarchy([
		{
			id: page.parent,
			path: base,
			name: "StudyScene",
			parent: "",
			type: "Node2D",
			script: "",
			source: "",
			controller: "",
		},
		...page.lines.map(([id, name, type, count, path]) => {
			assert(path === base + "/" + name && Number.isInteger(count) && typeof id === "string", "invalid page");
			return { id, name, type, path, parent: base, script: "", source: "", controller: "" };
		}),
	]);
}
let page, wide;
const comparisons = new Map();
function accept(packet, op, key, i, sent) {
	const begin = now();
	let tree,
		selected = "",
		group;
	const coord = key.startsWith("flat") ? i & 1 : 25 * (i & 1);
	const expected = "/root/StudyScene/Test" + coord;
	const query = key + "/" + (i & 1);
	if (op === "full" || op === "noSort" || op === "fullWindow") {
		const scene = decode(packet, "study");
		if (scene?.type !== "scene") throw Error("real protocol rejected");
		const count = key.endsWith("2000") ? 2000 : 100;
		assert(scene.items.length === count && !scene.truncated, "truncated");
		tree = hierarchy(scene.items);
		selected = scene.selected;
		const obj = tree.ids.get(selected);
		assert(obj?.path === expected, "wrong full selection");
		const earlier = comparisons.get(query);
		if (earlier) {
			assert(
				obj.id === earlier.instance &&
					obj.path === earlier.path &&
					obj.type === earlier.type &&
					obj.source === earlier.scene &&
					obj.script === earlier.script &&
					JSON.stringify(obj.position) === JSON.stringify(earlier.world),
				"mismatch between detail and full",
			);
		}
		if (op === "full") wide = tree;
		if (op === "fullWindow") {
			// Receive, validate and index the exact same full packet. Replace only
			// the React render with the root and 48 visible child rows.
			const root = tree.roots[0];
			tree = hierarchy([root, ...(tree.children.get(root.id) || []).slice(0, 48)]);
		}
		group = groups[op];
	} else if (op === "page" || op === "burst") {
		tree = page = asTree(packet.data);
		assert(tree.ids.size === 49, "expected 48 children");
		group = groups.slice;
	} else if (op === "detail" || op === "detailWide" || op === "quote" || op === "jump") {
		const x = packet.data.target;
		assert(x.path === expected && page.ids.get(x.instance)?.path === expected, "wrong target");
		comparisons.set(query, x);
		if (op === "quote") {
			assert(packet.data.parent.path === "/root/StudyScene", "bad parent");
			assert(packet.data.children.length === (key.startsWith("flat") ? 0 : 12), "bad children");
		} else {
			tree = op === "detailWide" ? wide : op === "jump" ? asTree(packet.data.page) : page;
			selected = x.instance;
			group = op === "detailWide" ? groups.detailWide : op === "jump" ? groups.jump : groups.detail;
		}
	} else if (op === "index") {
		assert(packet.data.length === Number(key.replace(/\D/g, "")), "bad index");
	} else if (op !== "bytes" && op !== "empty") throw Error("unexpected op");
	const modeled = now();
	if (group) group.show(tree, selected);
	const commit = now();
	if (selected) assert(group.selected() === expected, "selection did not reach DOM");
	return {
		parentMs: begin - sent,
		modelMs: modeled - begin,
		commitMs: group ? commit - modeled : null,
		readyMs: group ? commit - sent : null,
		rendered: group ? group.count() : null,
	};
}
async function connect() {
	const get = async (file) => (await fetch(file)).arrayBuffer();
	const [wasm, zip] = await Promise.all([get("wasm"), get("zip")]);
	const frame = document.createElement("iframe");
	frame.sandbox = "allow-scripts";
	frame.style.cssText = "position:fixed;right:0;top:0;width:640px;height:360px";
	const { promise, resolve, reject } = Promise.withResolvers();
	const timeout = setTimeout(() => reject(Error("engine timeout")), 17000);
	function bootstrap(event) {
		if (event.source !== frame.contentWindow || event.origin !== "null" || event.data?.channel !== "studio.port")
			return;
		window.removeEventListener("message", bootstrap);
		const port = event.ports[0];
		port.onmessage = ({ data }) => {
			if (data.type === "failure") reject(Error(data.message));
			else if (data.type === "study-ready") {
				clearTimeout(timeout);
				resolve({ port, checks: data.checks });
			}
		};
		port.postMessage({ op: "load", token: "study", wasm, zip }, [wasm, zip]);
	}
	window.addEventListener("message", bootstrap);
	frame.src = "sandbox";
	document.body.appendChild(frame);
	return promise;
}
window.runStudy = async (reps) => {
	const { port, checks } = await connect();
	const rows = [];
	const gl = document.createElement("canvas").getContext("webgl2");
	const debug = gl?.getExtension("WEBGL_debug_renderer_info");
	const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : "unknown";
	const ask = async (key, op, i) => {
		const { promise, resolve, reject } = Promise.withResolvers();
		const timeout = setTimeout(() => reject(Error("no answer " + op)), 8500);
		let timings;
		const sent = now();
		port.onmessage = ({ data }) => {
			try {
				if (data.type === "failure") throw Error(data.message);
				if (data.type === "study-report") {
					clearTimeout(timeout);
					if (op !== "setup") assert(timings && data.report.op === op, "out of order reply");
					resolve({ ...data.report, ...timings, decodeMs: data.decodeMs, postMs: data.postMs });
				} else timings = accept(data, op, key, i, sent);
			} catch (e) {
				reject(e);
			}
		};
		port.postMessage({ channel: "host.1", op, key, i });
		const row = await promise;
		const gapMs = (await raf()) - sent;
		return { ...row, gapMs };
	};
	for (const key of ["flat100", "flat2000", "mixed2000", "mixed10000", "flat10000"]) {
		const { methods } = await ask(key, "setup", 0);
		await ask(key, "page", 0);
		if (methods.includes("full")) await ask(key, "full", 0);
		for (let i = -2; i < reps; i++) {
			const shift = ((i + 2) * 5) % methods.length;
			for (const method of [...methods.slice(shift), ...methods.slice(0, shift)]) {
				const result = await ask(key, method, i);
				if (i >= 0) rows.push(result);
			}
		}
	}
	return { checks, renderer, rows };
};

window.clickStudy = async () => {
	const { port, checks } = await connect();
	const root = mount();
	let armed, ready;
	function reset() {
		armed = Promise.withResolvers();
	}
	reset();
	port.onmessage = ({ data }) => {
		const arrived = performance.timeOrigin + now();
		if (data.type === "study-report") {
			ready.resolve();
			return;
		}
		try {
			assert(data.down > 0, "no pointer event");
			let model, item, total;
			if (data.type === "scene") {
				const scene = decode(data, "study");
				assert(
					scene?.type === "scene" && !scene.truncated && scene.items.length === 2000,
					"incomplete full response",
				);
				model = hierarchy(scene.items);
				item = model.ids.get(scene.selected);
				total = model.children.get(model.roots[0].id).length;
			} else {
				assert(
					data.type === "jump" && data.run.startsWith("study:") && Number.isSafeInteger(data.revision),
					"unrecognized " + data.type,
				);
				const segment = asTree(data.page);
				const x = data.target;
				item = segment.ids.get(x.instance);
				assert(
					item?.path === x.path && data.kids.parent === x.instance && data.page.offset > 0,
					"wrong page: " +
						JSON.stringify([
							x.path,
							x.instance,
							item?.path,
							data.kids.parent,
							data.page.offset,
							data.page.lines.at(-1),
							data.page.total,
						]),
				);
				item.position = x.world;
				total = data.page.total;
				const children = data.kids.lines.map(([id, name, type, n, path]) => ({
					id,
					name,
					type,
					path,
					parent: x.path,
					script: "",
					source: "",
					controller: "",
				}));
				model = hierarchy([...segment.ids.values(), ...children]);
			}
			const before = now();
			root.show(model, item.id);
			const end = now();
			assert(root.selected() === item.path, "failed to reveal node");
			armed.resolve({
				id: item.id,
				path: item.path,
				position: item.position,
				total,
				count: model.children.get(item.id).length,
				rows: root.count(),
				domMs: performance.timeOrigin + end - data.down,
				arrivalMs: arrived - data.down,
				reactMs: end - before,
			});
		} catch (e) {
			armed.reject(e);
		}
	};
	window.setMethod = (params) => {
		ready = Promise.withResolvers();
		port.postMessage({ channel: "host.1", ...params });
		return ready.promise;
	};
	window.nextClick = async () => {
		const expires = AbortSignal.timeout(6000);
		expires.onabort = () => local.reject(Error("click response timeout"));
		const local = armed;
		try {
			return await local.promise;
		} finally {
			expires.onabort = null;
			reset();
		}
	};
	return checks;
};
