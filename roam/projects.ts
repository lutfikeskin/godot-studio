import {
	arr,
	bool,
	int,
	lit,
	method,
	num,
	obj,
	opt,
	Server,
	type Static,
	str,
	tuple,
	union,
} from "@earendil-works/pi-roam/v1";
import { studioPlugin } from "./plugin.ts";
import { versionMethods } from "./version-schema.ts";

const meta = obj({ name: str(), folder: str(), scenes: arr(str()), main: str() });
export type ProjectInfo = Static<typeof meta>;
const answer = obj({ project: opt(meta), error: opt(str()) });
const path = str({ min: 1, max: 1024 });
// Owner-only metadata from the selected preview, never from a project-supplied packet.
const extent = num({ min: 0, max: 200000 });
const geometry = obj({
	vertices: int({ min: 3, max: 4096 }),
	triangles: int({ min: 1, max: 2048 }),
	size: tuple([extent, extent, extent]),
});
const resource = obj({
	key: path,
	bytes: int({ min: 0, max: 3 * 1024 * 1024 }),
	sha256: str({ min: 64, max: 64 }),
	kind: union([lit("scene"), lit("script"), lit("resource"), lit("shader"), lit("image"), lit("sound"), lit("model")]),
	model: opt(geometry),
	root: opt(str({ max: 48 })),
	nodes: opt(int({ min: 0 })),
	width: opt(int({ min: 1, max: 512 })),
	height: opt(int({ min: 1, max: 512 })),
	sampleRate: opt(int({ min: 8000, max: 48000 })),
	channels: opt(int({ min: 1, max: 2 })),
	frames: opt(int({ min: 1, max: 65536 })),
	colors: arr(str({ max: 7 }), { max: 5 }),
	links: arr(path, { max: 6 }),
});
const shelf = obj({ cards: arr(resource, { max: 512 }), total: int({ min: 0, max: 512 }) });
const dimension = union([lit("Sprite2D"), lit("Sprite3D")]);
const ticket = str({ min: 36, max: 36 });
const proof = obj({ ticket });
const coord = int({ min: -1000000000, max: 1000000000 });
const importResult = obj({
	issue: opt(str()),
	warning: opt(str()),
	done: opt(bool()),
	receipt: opt(ticket),
	proposal: opt(
		obj({
			ticket,
			existing: opt(bool()),
			key: path,
			scene: path,
			kind: union([
				lit("Sprite2D"),
				lit("Sprite3D"),
				lit("AudioStreamPlayer2D"),
				lit("AudioStreamPlayer3D"),
				lit("MeshInstance3D"),
			]),
			model: opt(geometry),
			width: opt(int()),
			height: opt(int()),
			wave: opt(obj({ sampleRate: int(), channels: int(), frames: int(), offset: int() })),
			node: path,
			sha256: str(),
			bytes: int(),
			before: str(),
			after: str(),
		}),
	),
});
const preview = obj({
	url: str(),
	wasm: str(),
	zip: str(),
	token: str(),
	shelf: opt(shelf),
	mix: opt(bool()),
	target: opt(obj({ kind: dimension, x: int(), y: int(), z: opt(int()) })),
});
const origin = obj({ folder: path, run: path });
const diskIssue = opt(
	union([lit("access"), lit("busy"), lit("failed"), lit("unavailable"), lit("expired"), lit("stale")]),
);
const diskReview = obj({
	ticket,
	editor: union([lit("off"), lit("available"), lit("running")]),
	changes: arr(obj({ key: path, kind: union([lit("added"), lit("removed"), lit("changed")]) }), { max: 1026 }),
	indexChanged: bool(),
});
export const Library = studioPlugin.remote("library", {
	version: 8,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		...versionMethods,
		checkDisk: method(origin, obj({ issue: diskIssue, changed: opt(bool()) })),
		reviewDisk: method(origin, obj({ issue: diskIssue, review: opt(diskReview) })),
		discardDisk: method(proof, bool()),
		launchEditor: method(proof, obj({ issue: diskIssue, started: opt(bool()) })),
		reloadDisk: method(proof, obj({ issue: diskIssue, frame: opt(preview), project: opt(meta) })),
		preparePlacement: method(
			obj({
				folder: path,
				run: path,
				key: path,
				sha256: str({ min: 64, max: 64 }),
				x: coord,
				y: coord,
				z: opt(coord),
			}),
			importResult,
		),
		prepareMedia: method(
			obj({
				folder: path,
				run: path,
				key: str({ min: 5, max: 64 }),
				data: str({ max: 174764 }),
				x: coord,
				y: coord,
				z: opt(coord),
			}),
			importResult,
		),
		applyMedia: method(proof, importResult),
		undoMedia: method(proof, importResult),
		discardMedia: method(proof, bool()),
		scan: method(obj({ folder: path }), answer),
		create: method(obj({ parent: path, name: str({ min: 1, max: 64 }), kind: str({ max: 2 }) }), answer),
		open: method(
			obj({ folder: path, scene: str({ min: 1, max: 240 }) }),
			obj({
				error: opt(str()),
				frame: opt(preview),
				project: opt(meta),
			}),
		),
	},
});
