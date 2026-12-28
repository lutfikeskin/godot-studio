import { arr, int, lit, method, obj, opt, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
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
	kind: union([lit("scene"), lit("script"), lit("resource"), lit("shader")]),
	root: opt(str({ max: 48 })),
	nodes: opt(int({ min: 0 })),
	colors: arr(str({ max: 7 }), { max: 5 }),
	links: arr(path, { max: 6 }),
});
const shelf = obj({ cards: arr(resource, { max: 512 }), total: int({ min: 0, max: 512 }) });
export const Library = studioPlugin.remote("library", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		scan: method(obj({ folder: path }), answer),
		create: method(obj({ parent: path, name: str({ min: 1, max: 64 }), kind: str({ max: 2 }) }), answer),
		open: method(
			obj({ folder: path, scene: str({ min: 1, max: 240 }) }),
			obj({
				error: opt(str()),
				frame: opt(obj({ url: str(), wasm: str(), zip: str(), token: str(), shelf: opt(shelf) })),
			}),
		),
	},
});
