import {
	arr,
	bool,
	editor,
	int,
	lit,
	method,
	obj,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	ThingId,
} from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { studioPlugin } from "./plugin.ts";

export const frameLabels = studioPlugin.messages({
	en: {
		title: "Godot Studio",
		read: "Read shared Godot data; submit for Review or one explicitly authorized Auto write",
		status: "See the Godot Studio connection",
	},
	tr: {
		title: "Godot Studio",
		read: "Paylaşılan Godot verilerini incele; Review önerisi veya açık izinle tek Auto paketi gönder",
		status: "Godot Studio bağlantısını gör",
	},
	de: {
		title: "Godot Studio",
		read: "Freigegebene Godot-Daten lesen; Änderungen zur Prüfung oder mit Auto-Freigabe einmalig anwenden",
		status: "Godot-Studio-Verbindung sehen",
	},
});
const run = str({ min: 1, max: 120 });
export const ExactNode = obj({ run, frame: int({ min: 0 }), id: str({ min: 1, max: 21 }) });
export const ReadResult = obj({ available: bool(), data: opt(str({ max: 48000 })) });
export type Result = Static<typeof ReadResult>;
const grant = str({ min: 1, max: 64 });
const sha = str({ min: 64, max: 64 });
export const Suggestion = obj({
	target: ExactNode,
	sha256: sha,
	summary: str({ min: 1, max: 300 }),
	before: str({ min: 1, max: 6000 }),
	after: str({ max: 6000 }),
});
export type Suggestion = Static<typeof Suggestion>;
const receipt = { id: grant, script: str(), node: str(), base: sha, next: sha };
const delta = obj({ key: str(), created: bool(), before: str(), after: str(), base: sha, next: sha });
const preview = obj({
	...receipt,
	line: int(),
	before: str(),
	after: str(),
	summary: str(),
	files: opt(arr(delta)),
	trial: opt(str()),
});
export type ReviewPreview = Static<typeof preview>;
const status = obj({
	armed: bool(),
	busy: bool(),
	script: opt(obj({ editable: bool(), ready: bool() })),
	desk: opt(grant),
	project: opt(grant),
	pending: opt(preview),
	undo: opt(obj(receipt)),
	auto: opt(bool()),
	automatic: opt(preview),
	autoIssue: opt(str()),
});
export type ReviewStatus = Static<typeof status>;
export const ReviewDesk = studioPlugin.remote("review-desk", {
	version: 2,
	params: { session: SessionId, machine: str(), folder: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { status: str() },
	methods: {
		readStatus: method(obj({}), status),
		reject: method(obj({ id: grant }), bool()),
		apply: method(obj({ id: grant, next: sha }), str()),
		undo: method(obj({ id: grant, base: sha }), str()),
		finish: method(obj({ desk: grant, discard: opt(grant) }), bool()),
	},
});
const sourcePreview = obj({
	ticket: grant,
	script: str({ max: 240 }),
	sha256: str({ max: 64 }),
	text: str({ max: 24576 }),
});
export type SourcePreview = Static<typeof sourcePreview>;
const fileKey = str({ min: 1, max: 230 });
export const ProjectQuery = obj({
	key: opt(fileKey),
	offset: opt(int({ min: 0, max: 3200000 })),
	find: opt(str({ min: 1, max: 120 })),
	links: opt(bool()),
});
export type ProjectQuery = Static<typeof ProjectQuery>;
export const StageFile = obj({
	revision: grant,
	key: fileKey,
	mode: str({ min: 1, max: 12 }),
	body: opt(str({ max: 48000 })),
});
export type StageFile = Static<typeof StageFile>;
export const SubmitProject = obj({ revision: grant, summary: str({ min: 1, max: 300 }), auto: opt(grant) });
export type SubmitProject = Static<typeof SubmitProject>;
const manifest = obj({
	ticket: grant,
	viewport: obj({ width: int(), height: int() }),
	main: fileKey,
	scene: fileKey,
	rows: arr(obj({ key: fileKey, bytes: int(), editable: bool(), hash: sha })),
	pngs: opt(arr(fileKey, { min: 1, max: 16 })),
	wavs: opt(arr(fileKey, { min: 1, max: 8 })),
	objs: opt(arr(fileKey, { min: 1, max: 4 })),
});
export type Manifest = Static<typeof manifest>;
const index = int({ min: 0, max: 23 });
export const PictureRequest = obj({ id: grant, index });
export const PictureResult = obj({
	available: bool(),
	id: opt(grant),
	revision: opt(grant),
	index: opt(index),
	width: opt(int({ min: 1, max: 640 })),
	height: opt(int({ min: 1, max: 640 })),
	sha256: opt(sha),
	image: opt(obj({ type: lit("image"), mimeType: lit("image/png"), data: str({ min: 1, max: 1048576 }) })),
});
export type PictureResult = Static<typeof PictureResult>;
export const PlayRequest = obj({
	revision: grant,
	scene: opt(fileKey),
	plan: str({ min: 2, max: 12000 }),
	frames: opt(arr(index, { min: 1, max: 3 })),
});
export type PlayRequest = Static<typeof PlayRequest>;
export const TrialId = obj({ id: grant });
const job = { ticket: grant, id: grant };
export const ProjectScope = studioPlugin.remote("project-scope", {
	version: 7,
	params: { session: SessionId, view: grant },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { trial: str() },
	methods: {
		readTrial: method(obj({ ticket: grant }), str()),
		renew: method(obj({ ticket: grant, epoch: grant, revision: grant }), bool()),
		automation: method(obj({ ticket: grant, enable: bool(), window: opt(grant) }), bool()),
		testing: method(
			obj({
				ticket: grant,
				enable: bool(),
				window: opt(grant),
				allowPng: opt(bool()),
				allowWav: opt(bool()),
				allowObj: opt(bool()),
			}),
			bool(),
		),
		visuals: method(obj({ ticket: grant, enable: bool(), window: opt(grant) }), bool()),
		picture: method(obj({ ...job, index }), PictureResult),
		begin: method(
			obj(job),
			obj({ frame: opt(obj({ url: str(), wasm: str(), zip: str(), mix: opt(bool()), token: grant })) }),
		),
		upload: method(obj({ ...job, token: grant, capture: str({ min: 1, max: 922000 }) }), bool()),
		finishTest: method(
			obj({
				...job,
				token: grant,
				observations: str({ max: 24000 }),
				error: str({ max: 1500 }),
			}),
			bool(),
		),
		preview: method(obj({ at: Location, run }), obj({ manifest: opt(manifest), error: opt(str()) })),
		peek: method(
			obj({ ticket: grant, key: fileKey }),
			obj({ text: opt(str()), uses: opt(arr(fileKey)), usedBy: opt(arr(fileKey)) }),
		),
		allow: method(obj({ ticket: grant, thing: ThingId }), obj({ grant: opt(grant), seconds: int() })),
		close: method(obj({ ticket: grant }), bool()),
		download: method(obj({ ticket: grant }), obj({ zip: opt(str()), error: opt(str()) })),
	},
});
// No seed. Only a person may opt a session into this interface. The marker
// persists, not the contents. No path parameter or command contract.
export const FrameKind = studioPlugin.thing("frame", {
	version: 3,
	make: { atLeast: editor, for: "people" },
	override: true,
	input: obj({}),
	state: {},
	methods: {
		tree: method(obj({ at: Location }), ReadResult),
		inspect: method(obj({ at: Location, target: ExactNode }), ReadResult),
		source: method(obj({ at: Location, target: ExactNode }), ReadResult),
		project: method(obj({ at: Location, query: ProjectQuery }), ReadResult),
		playtest: method(obj({ at: Location, edit: PlayRequest }), ReadResult),
		report: method(obj({ at: Location, id: grant }), ReadResult),
		picture: method(obj({ at: Location, id: grant, index }), PictureResult),
		stage: method(obj({ at: Location, edit: StageFile }), ReadResult),
		submit: method(obj({ at: Location, edit: SubmitProject }), ReadResult),
		reviewing: method(obj({}), bool()),
		propose: method(obj({ at: Location, edit: Suggestion }), ReadResult),
		connected: method(obj({}), bool()),
	},
	ticks: {
		view: { for: "people", atLeast: editor, label: frameLabels.message("status"), gives: ["connected"] },
		use: {
			for: "agents",
			atLeast: editor,
			label: frameLabels.message("read"),
			gives: [
				"tree",
				"inspect",
				"source",
				"reviewing",
				"propose",
				"project",
				"stage",
				"submit",
				"playtest",
				"report",
				"picture",
			],
		},
	},
});
// The hold owns a live read grant. Never cache it after leaving Inspect.
export const FrameShare = studioPlugin.remote(
	"frame-share",
	{
		version: 1,
		params: { session: SessionId, view: str({ min: 1, max: 80 }) },
		hostAddress: () => Server(),
		admission: obj({}),
		state: {},
		methods: {
			share: method(
				obj({ at: Location, thing: ThingId, body: str({ min: 1, max: 48000 }) }),
				obj({ grant: str(), seconds: int() }),
			),
			revoke: method(obj({ grant }), bool()),
			previewScript: method(obj({ grant }), obj({ preview: opt(sourcePreview) })),
			approveScript: method(obj({ grant, ticket: grant }), bool()),
			revokeScript: method(obj({ grant }), bool()),
			startReview: method(obj({ grant }), bool()),
		},
	},
	{ linger: false },
);
