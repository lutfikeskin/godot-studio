import { method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { studioPlugin } from "./plugin.ts";

// Fixed demo, independent from the owner-only project library.
export const StageLaunch = studioPlugin.remote("launch", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { start: method(obj({}), obj({ url: str() })) },
});
