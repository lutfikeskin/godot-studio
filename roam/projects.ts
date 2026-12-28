import { arr, method, obj, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { studioPlugin } from "./plugin.ts";

const meta = obj({ name: str(), folder: str(), scenes: arr(str()), main: str() });
export type ProjectInfo = Static<typeof meta>;
const answer = obj({ project: opt(meta), error: opt(str()) });
const path = str({ min: 1, max: 1024 });
export const Library = studioPlugin.remote("library", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		scan: method(obj({ folder: path }), answer),
		create: method(obj({ parent: path, name: str({ min: 1, max: 64 }), kind: str({ max: 2 }) }), answer),
		open: method(
			obj({ folder: path, scene: str({ min: 1, max: 240 }) }),
			obj({ error: opt(str()), frame: opt(obj({ url: str(), wasm: str(), zip: str(), token: str() })) }),
		),
	},
});
