import { arr, bool, int, lit, method, obj, opt, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { studioPlugin } from "./plugin.ts";

const meta = obj({ name: str(), folder: str(), scenes: arr(str()), main: str() });
export type ProjectInfo = Static<typeof meta>;
const answer = obj({ project: opt(meta), error: opt(str()) });
const path = str({ min: 1, max: 1024 });
// Owner-only metadata from the selected preview, never from a project-supplied packet.
const resource = obj({
	key: path,
	bytes: int({ min: 0, max: 3 * 1024 * 1024 }),
	sha256: str({ min: 64, max: 64 }),
	kind: union([lit("scene"), lit("script"), lit("resource"), lit("shader"), lit("image")]),
	root: opt(str({ max: 48 })),
	nodes: opt(int({ min: 0 })),
	width: opt(int({ min: 1, max: 512 })),
	height: opt(int({ min: 1, max: 512 })),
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
			key: path,
			scene: path,
			kind: dimension,
			width: int(),
			height: int(),
			node: path,
			sha256: str(),
			bytes: int(),
			before: str(),
			after: str(),
		}),
	),
});
export const Library = studioPlugin.remote("library", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		preparePng: method(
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
		applyPng: method(proof, importResult),
		undoPng: method(proof, importResult),
		discardPng: method(proof, bool()),
		scan: method(obj({ folder: path }), answer),
		create: method(obj({ parent: path, name: str({ min: 1, max: 64 }), kind: str({ max: 2 }) }), answer),
		open: method(
			obj({ folder: path, scene: str({ min: 1, max: 240 }) }),
			obj({
				error: opt(str()),
				frame: opt(
					obj({
						url: str(),
						wasm: str(),
						zip: str(),
						token: str(),
						shelf: opt(shelf),
						target: opt(obj({ kind: dimension, x: int(), y: int(), z: opt(int()) })),
					}),
				),
			}),
		),
	},
});
