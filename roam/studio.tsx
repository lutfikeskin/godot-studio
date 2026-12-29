import { Button, Field, IconButton, SegmentedControl, Stack, TextArea } from "@earendil-works/elanor-react";
import {
	DockToRightIcon,
	ErrorLine,
	FolderOpenIcon,
	HomeIcon,
	RestartAltIcon,
	UndoIcon,
} from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useEffectEvent,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { AssetBrowser } from "./asset-browser.tsx";
import { sharedFrame } from "./context.ts";
import { hierarchy } from "./hierarchy.ts";
import { localizeIssue } from "./issues.ts";
import type { Language } from "./language.ts";
import { useLanguage } from "./locale.tsx";
import type { DiskIssue, NativeActions } from "./native.ts";
import { NativePanel } from "./native-panel.tsx";
import { ChildPicker, NodeTrail, NodeTree } from "./node-tree.tsx";
import { sceneFeed, type TreeView } from "./outline.ts";
import type { PngActions, PngTarget } from "./png-api.ts";
import { PngImport } from "./png-import.tsx";
import { Properties } from "./properties.tsx";
import { type Command, decode, quote, type Runtime, type Scene, type SceneItem } from "./protocol.ts";
import { QuotePreview } from "./quote-preview.tsx";
import {
	addReference,
	assetReference,
	compose,
	frameCandidate,
	MAX_TEXT,
	type PreviewList,
	type Reference,
	referenceWarning,
} from "./references.ts";
import { type RelayBoot, relayDelay, relayProgress } from "./relay-boot.ts";
import type { ResourceCard, ResourceShelf } from "./resource-cards.ts";
import { useResourceDrag } from "./resource-drag.ts";
import { BeforeSwitch, ReportReview, useNavigation } from "./review-flow.tsx";
import ds from "./scene-drop.module.css";
import { useSceneDrop } from "./scene-drop.ts";
import s from "./studio.module.css";
import { type Feedback, studioCopy } from "./studio-copy.ts";
import { type ChangeRow, changeReference } from "./visual.ts";
import { VisualTray } from "./visual-changes.tsx";
export type Preview = {
	accept?: () => void;
	url: string;
	wasm: string;
	token: string;
	mix?: boolean;
	zip: string;
	shelf?: ResourceShelf;
	target?: PngTarget;
};
export type Game = {
	destination: string;
	png?: PngActions;
	native?: NativeActions & {
		replacement: (ticket: string) => Promise<{ issue?: DiskIssue; frame?: Preview; accept?: () => void }>;
	};
	versions?: (locked: boolean) => ReactNode;
	createBound?: () => Promise<string | undefined>;
	folder: string;
	machine: string;
	title: string;
	scene: string;
	scenes: string[];
	refresh?: () => Promise<void>;
	choose: (scene: string) => void;
	open: () => Promise<Preview>;
};

const paths = {
	play: "M7 4v16l13-8L7 4Z",
	inspect: "M4 3 20 13l-7 1-4 7L4 3Z",

	move: "M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3",
	focus: "M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
	quote: "M4 7h6v6l-5 5 2-5H4zm10 0h6v6l-5 5 2-5h-3z",

	copy: "M8 8h12v13H8ZM4 15V3h11",
};
function Icon({ name }: { name: keyof typeof paths }) {
	return (
		<svg
			aria-hidden="true"
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.65"
			strokeLinejoin="round"
			strokeLinecap="round"
		>
			<path d={paths[name]} />
		</svg>
	);
}
// Godot uses 32-bit transforms. Don't write display rounding back on blur.
function numeric(value?: number) {
	return value === undefined ? undefined : Number(value.toPrecision(7));
}
function Details({
	values,
	total,
	kids,
	node,
	send,
	attach,
}: {
	values: Scene["inspector"];
	node: SceneItem;
	kids: SceneItem[];
	total?: number;
	send: (c: Command) => void;
	attach: () => void;
}) {
	const t = studioCopy[useLanguage()];
	return (
		<section className={s.details} data-testid="inspector">
			<div className={s.label}>
				Inspector
				<ChildPicker
					key={node.id}
					count={total}
					nodes={kids}
					parent={node.id}
					send={send}
					select={(id) => send({ op: "select", id })}
				/>
			</div>
			<div className={s.item} data-selectable="">
				<strong>{node.name}</strong>
				<span>{node.type}</span>
			</div>
			{node.position && (
				<fieldset className={s.axes}>
					<legend>{t.world}</legend>
					{(["x", "y", "z"] as const).slice(0, node.position.length).map((axis, i) => (
						<Field.Root data-axis={axis} key={axis}>
							<Field.Label>
								{axis.toUpperCase()}
								<span className={s.srOnly}> {t.axis}</span>
							</Field.Label>
							<Field.Control
								aria-label={`${axis.toUpperCase()} ${t.axis}`}
								key={node.id + axis + node.position?.[i]}
								type="number"
								readOnly={node.readOnly}
								title={node.readOnly ? (node.layer ? t.locked : t.readOnly) : undefined}
								min={node.layer ? -1000000 : -6}
								max={node.layer ? 1000000 : 6}
								step={0.1}
								defaultValue={numeric(node.position?.[i])}
								onKeyDown={(e) => {
									if (!(e.currentTarget instanceof HTMLInputElement)) return;
									if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
									if (e.key === "Enter") e.currentTarget.blur();
									if (e.key === "Escape") {
										e.currentTarget.value = String(numeric(node.position?.[i]));
										e.currentTarget.blur();
									}
								}}
								onBlur={(e) => {
									if (!(e.currentTarget instanceof HTMLInputElement)) return;
									const n = e.currentTarget.valueAsNumber;
									e.currentTarget.value = String(numeric(node.position?.[i]));
									if (!Number.isFinite(n) || Math.abs(n) > (node.layer ? 1000000 : 6)) return;
									if (!node.readOnly && n !== numeric(node.position?.[i]))
										send({ op: "set", id: node.id, axis, value: n });
								}}
							/>
						</Field.Root>
					))}
				</fieldset>
			)}
			{values && <Properties id={node.id} values={values} send={send} />}
			<Stack className={s.quoteActions} gap="small" align="stretch">
				<Button hierarchy="secondary" onClick={attach} iconStart={<Icon name="quote" />}>
					{t.quote}
				</Button>
			</Stack>
			<dl data-selectable="">
				<dt>{t.node}</dt>
				<dd>{node.path}</dd>
				{node.rect && (
					<>
						<dt>{t.ui}</dt>
						<dd>
							{node.rect[0]}, {node.rect[1]} · {node.rect[2]} × {node.rect[3]}
						</dd>
					</>
				)}
				<dt>{t.scene}</dt>
				<dd>{node.runtimeOnly ? t.transient : node.source || t.unknown}</dd>
				{(node.script || node.controller) && (
					<>
						<dt>{node.script ? t.script : t.sceneCode}</dt>
						<dd>{node.script || node.controller}</dd>
					</>
				)}
				{node.origin && node.origin !== node.path && (
					<>
						<dt>{t.instance}</dt>
						<dd>{node.origin}</dd>
					</>
				)}
				{node.links?.length ? (
					<>
						<dt>{t.signals}</dt>
						<dd>{node.links.join(" · ")}</dd>
					</>
				) : null}
			</dl>
		</section>
	);
}

function Notebook({ value, onClear, notice }: { value: string; onClear: () => void; notice?: string }) {
	const lang = useLanguage();
	const t = studioCopy[lang];
	const [note, setNote] = useState("");
	const [result, setResult] = useState<"copied" | "manual" | "">("");
	const combined = [value, note].filter(Boolean).join("\n\n");
	useEffect(() => {
		if (value) setResult("");
	}, [value]);
	return (
		<section className={s.book}>
			<div className={s.label}>{t.draft}</div>
			{notice && <output>{referenceWarning(notice, lang)}</output>}
			{value ? (
				<>
					<pre data-selectable="" data-testid="draft">
						{value}
					</pre>
					<Button density="compact" hierarchy="tertiary" onClick={onClear}>
						{t.remove}
					</Button>
				</>
			) : (
				<p>
					{lang === "tr" ? (
						<>
							Bir nesne seçip <b>Alıntıla</b> ile o andaki bilgilerini buraya ekle.
						</>
					) : (
						<>
							Select an object and choose <b>Quote</b> to add a snapshot here.
						</>
					)}
				</p>
			)}
			<div className={s.composer}>
				<TextArea
					aria-label={t.note}
					value={note}
					onChange={(e) => {
						setNote(e.target.value);
						setResult("");
					}}
					placeholder={t.noteHint}
				/>
				<Button
					type="button"
					iconStart={<Icon name="copy" />}
					disabled={!combined}
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(combined);
							setResult("copied");
						} catch {
							setResult("manual");
						}
					}}
				>
					{result ? t[result] : t.copy}
				</Button>
			</div>
			<small>{t.local}</small>
		</section>
	);
}

export function Studio({
	frameUrl,
	game,
	onBack,
	sessionKey,
	engineLabel = "Godot 4.7.2 · WebGL 2",
	agent,
	onQuote,
	framePanel,
	toolbar,
}: {
	toolbar?: ReactNode;
	framePanel?: (run: string, body: string | undefined, reopen: () => void) => ReactNode;
	frameUrl: string | (() => Promise<string>);
	game?: Game;
	onBack?: () => void;
	sessionKey?: string;
	engineLabel?: string;
	agent?: ReactNode;
	onQuote?: (text: string) => boolean;
}) {
	const lang = useLanguage();
	const t = studioCopy[lang];
	const [scene, setScene] = useState<Scene>();
	const { request: navigate, prompt, ready: proposalReady, report: reportReview } = useNavigation();
	const [tips, showTips] = useState(false);
	const [outline, showOutline] = useState<TreeView>();
	const quoteRequest = useRef(0);
	const waitingFor = useRef<
		{ request: number; session?: string; run: string; id: string; lang: Language } | undefined
	>(undefined);
	const [checking, setChecking] = useState(0);
	const check = useRef<
		| {
				request: number;
				session?: string;
				run?: string;
				source: string;
				cycle: number;
				rev?: number;
				until: number;
				rows: ChangeRow[];
				lang: Language;
		  }
		| undefined
	>(undefined);
	const cancelCheck = useCallback(() => {
		if (!check.current) return;
		check.current = undefined;
		setChecking(0);
	}, []);
	useEffect(() => {
		if (!checking || check.current?.request !== checking) return;
		const timer = setTimeout(
			() => {
				if (check.current?.request !== checking) return;
				cancelCheck();
				setFeedback("changed");
			},
			Math.max(0, check.current.until - performance.now()),
		);
		return () => clearTimeout(timer);
	}, [checking, cancelCheck]);
	const receiveChanges = useEffectEvent((snapshot: Scene, rev?: number) => {
		const pendingCheck = check.current;
		if (!pendingCheck) return;
		if (
			snapshot.run !== pendingCheck.run ||
			pendingCheck.cycle !== cycle ||
			source?.cycle !== cycle ||
			source.scene !== resource ||
			error ||
			moving ||
			snapshot.mode !== "inspect" ||
			binding ||
			pendingCheck.session !== sessionKey
		) {
			cancelCheck();
			return;
		}
		if (
			snapshot.status === "conflict" ||
			snapshot.status === "stale" ||
			performance.now() > pendingCheck.until ||
			rev !== pendingCheck.rev
		) {
			cancelCheck();
			return setFeedback("changed");
		}
		if (snapshot.changeRequest !== pendingCheck.request) return;
		cancelCheck();
		const path = snapshot.run !== undefined ? snapshot.resource : "res://relay.tscn";
		const reference =
			path === pendingCheck.source &&
			changeReference(path, snapshot.run ?? "demo", pendingCheck.rows, snapshot.changes, pendingCheck.lang);
		if (!reference) return setFeedback("changed");
		append(reference);
	});
	const receiveQuote = useEffectEvent((snapshot: Runtime) => {
		const pending = waitingFor.current;
		if (
			!pending ||
			snapshot.request !== pending.request ||
			snapshot.run !== pending.run ||
			pending.session !== sessionKey ||
			pending.id !== snapshot.selected
		)
			return;
		waitingFor.current = undefined;
		const item = snapshot.items[0];
		if (!item || scene?.mode !== "inspect" || scene.run !== snapshot.run || binding) return;
		append({
			id: JSON.stringify(["node", snapshot.run, item.id]),
			label: item.path,
			run: snapshot.run,
			text: quote(snapshot, item, game?.title, pending.lang),
			body: sharedFrame(snapshot, item),
		});
	});
	const meter = useRef<HTMLOutputElement>(null);
	type Pending = { items: PreviewList; notice?: string };
	const [pending, saveDraft] = useState(() => new Map<string | undefined, Pending>());
	const heldDraft = pending.get(sessionKey);
	const items = heldDraft?.items ?? [];
	const draft = compose(items);
	const [binding, lock] = useState(false);
	useLayoutEffect(() => {
		if (waitingFor.current?.session !== sessionKey || scene?.mode !== "inspect" || binding)
			waitingFor.current = undefined;
		if (
			check.current?.session !== sessionKey ||
			scene?.mode !== "inspect" ||
			binding ||
			check.current?.run !== scene?.run
		)
			cancelCheck();
	}, [sessionKey, scene?.mode, scene?.run, binding, cancelCheck]);
	function changePreview(nextItems: PreviewList) {
		cancelCheck();
		waitingFor.current = undefined;
		saveDraft((old) => {
			const next = new Map(old);
			if (nextItems.length) next.set(sessionKey, { items: nextItems });
			else next.delete(sessionKey);
			return next;
		});
	}
	function append(item: Reference) {
		cancelCheck();
		if (item.text.length > MAX_TEXT) {
			setFeedback("tooLong");
			return;
		}
		saveDraft((old) => {
			const existing = old.get(sessionKey)?.items ?? [];
			const value = addReference(existing, item);
			return new Map(old).set(
				sessionKey,
				typeof value === "string" ? { items: existing, notice: value } : { items: value },
			);
		});
		toggleRight(true);
	}
	async function bindPreview() {
		if (binding || !game?.createBound || !heldDraft) return;
		lock(true);
		try {
			const session = await game.createBound();
			if (!session) {
				setFeedback("kept");
				return;
			}
			saveDraft((old) => {
				if (old.get(sessionKey) !== heldDraft) return old;
				const next = new Map(old);
				next.delete(sessionKey);
				next.set(session, heldDraft);
				return next;
			});
		} catch {
			setFeedback("kept");
		} finally {
			lock(false);
		}
	}
	const [left, toggleLeft] = useState(() => window.innerWidth > 705);
	const [right, toggleRight] = useState(() => window.innerWidth >= 1164);
	const [error, setError] = useState("");
	const [boot, setBoot] = useState<RelayBoot>();
	const [cycle, reload] = useState(0);
	const [moving, showMove] = useState(false);
	const [pick, setPick] = useState(0);
	const [feedback, setFeedback] = useState<Feedback | "">("");
	const view = useRef<HTMLIFrameElement>(null);
	const cameraHome = useRef<HTMLButtonElement>(null);
	const undoButton = useRef<HTMLButtonElement>(null);
	const titleId = useId();
	const replacement = useRef<{ folder: string; scene: string; cycle: number; frame: Preview } | undefined>(undefined);
	const request = useEffectEvent(async (): Promise<Preview | string> => {
		const reviewed = replacement.current;
		if (reviewed) {
			replacement.current = undefined;
			// A confirmed reload must never fall back to an unreviewed read.
			if (reviewed.cycle === cycle && game?.folder === reviewed.folder && game.scene === reviewed.scene)
				return reviewed.frame;
			throw Error("Sahne yüklenemedi.");
		}
		return game ? game.open() : typeof frameUrl === "string" ? frameUrl : frameUrl();
	});
	const [source, setSource] = useState<{
		cycle: number;
		scene?: string;
		url: string;
		shelf?: ResourceShelf;
		target?: PngTarget;
	}>();
	const port = useRef<MessagePort | undefined>(undefined);
	const resource = game?.scene;
	const [widthMode, compact] = useState(0);
	const overlay = right && widthMode > 0;
	const covered = overlay || (widthMode === 2 && left);
	const importRun =
		scene?.run &&
		scene.resource === `res://${game?.scene}` &&
		source?.scene === resource &&
		source?.cycle === cycle &&
		!error &&
		scene.mode === "inspect"
			? scene.run
			: undefined;
	const noPosition = useCallback(() => setFeedback("noPosition"), []);
	const placement = useSceneDrop({
		run: game?.png && !moving && !checking && !binding && !covered ? importRun : undefined,
		rev: outline?.rev,
		session: sessionKey,
		cycle,
		target: source?.target,
		shelf: source?.shelf,
		send,
		fail: noPosition,
	});
	const receivePosition = useEffectEvent((data: unknown) => placement.receive(data));
	// The user can click Inspect on the old tree while Godot is already
	// running a replacement. Retry just that pause once, never replay inputs,
	// selections or edits. No timer or relaxed run check in the bridge.
	const pauseFrom = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		const intended = pauseFrom.current;
		if (!intended) return;
		if (!scene?.run || scene.mode === "inspect") pauseFrom.current = undefined;
		else if (scene.run !== intended) {
			pauseFrom.current = undefined;
			port.current?.postMessage({ channel: "host.1", op: "mode", id: "inspect", run: scene.run });
		}
	}, [scene?.run, scene?.mode]);
	useEffect(() => {
		let current = true,
			loaded = false,
			mix = false,
			token: string | undefined,
			wasm: ArrayBuffer | undefined,
			zip: Uint8Array | undefined;
		setBoot(undefined);
		setSource(undefined);
		setScene(undefined);
		showOutline(undefined);
		waitingFor.current = undefined;
		cancelCheck();
		let feed: ReturnType<typeof sceneFeed> | undefined;
		showMove(false);
		if (meter.current) meter.current.textContent = "";
		setError("");
		setFeedback("");
		setPick(0);
		let structure: SceneItem[] | undefined;
		const abort = new AbortController();
		const started = performance.now();
		let progress: RelayBoot | undefined;
		function expired() {
			if (loaded) return;
			if (resource) return fail("Motor yanıt vermedi. WebGL 2 ve sahne dosyalarını kontrol edin.");
			fail(
				progress
					? "Relay Point zaman aşımına uğradı. Bağlantını kontrol edip tekrar dene."
					: "Relay Point yükleyicisi yanıt vermedi. Sayfayı yenile.",
			);
		}
		let timeout = setTimeout(expired, 30000);
		function fail(detail: string) {
			if (current) {
				loaded = true;
				setError(detail);
				setScene(undefined);
				showMove(false);
			}
		}
		function update(data: unknown) {
			if (!current) return;
			// A bootstrap-only signal, never a target supplied by project data.
			// Ignore late Escapes if focus moved or Inspect is no longer mounted.
			if (data === "studio.escape") {
				if (document.hasFocus() && document.activeElement === view.current) cameraHome.current?.focus();
				return;
			}
			const kind = (data as { type?: unknown } | null)?.type;
			if (kind === "placement" && token) return receivePosition(data);
			if (
				kind === "drag" &&
				data &&
				typeof data === "object" &&
				"channel" in data &&
				data.channel === "studio.1" &&
				"active" in data &&
				typeof data.active === "boolean"
			) {
				if (data.active) cancelCheck();
				showMove(data.active);
				return;
			}
			let msg: ReturnType<typeof decode>;
			let rev: number | undefined;
			if (token && (kind === "scene" || kind === "branch")) {
				feed ??= sceneFeed(token);
				const update = feed(data);
				if (!update) return;
				if ("error" in update) return fail(update.error);
				if ("sync" in update) {
					port.current?.postMessage({ channel: "host.1", run: update.sync, op: "sync" });
					return;
				}
				if ("quote" in update) {
					receiveQuote(update.quote);
					return;
				}
				showOutline(update.view);
				if (kind === "branch") return;
				rev = update.view.rev;
				msg = update.state;
			} else msg = decode(data, token);
			if (!msg) return;
			if (msg.type === "scene") {
				receiveChanges(msg, rev);
				// Demo acknowledgements don't have the Lens feed's sequence
				// numbers. Never replay a delayed check as a scene update.
				if (msg.run === undefined && msg.changeRequest !== undefined) return;
				loaded = true;
				setError("");
				if (msg.run === undefined) {
					if (msg.structure) structure = msg.structure;
					const active = new Map(msg.items.map((n) => [n.id, n]));
					setScene(structure ? { ...msg, items: structure.map((n) => active.get(n.id) ?? n) } : msg);
				} else {
					setScene(msg);
				}
				if (msg.status === "hit") setPick((p) => p + 1);
				if (msg.mode === "play") showMove(false);
				if (msg.status) {
					switch (msg.status) {
						case "ambiguous_2d":
						case "gone":
						case "conflict":
						case "stale":
						case "deep":
						case "stale_pointer":
						case "foreign_ui":
							setFeedback(msg.status);
					}
				}
			} else if (msg.type === "metrics") {
				if (meter.current) meter.current.textContent = `${msg.fps} FPS  ·  p95 ${msg.p95} ms`;
			} else fail(msg.message);
		}
		function listen(e: MessageEvent) {
			if (!view.current || e.source !== view.current.contentWindow) return;
			if (resource) {
				if (
					e.origin !== "null" ||
					e.data?.channel !== "studio.port" ||
					port.current ||
					!e.ports[0] ||
					!wasm ||
					!zip ||
					!token
				)
					return;
				const channel = e.ports[0];
				port.current = channel;
				channel.onmessage = (event) => update(event.data);
				channel.postMessage({ op: "load", token, mix, wasm, zip: zip.buffer }, [wasm, zip.buffer]);
				zip = undefined;
				wasm = undefined;
			} else if (e.origin === window.location.origin) {
				const next = !loaded && current && relayProgress(e.data, progress);
				if (next) {
					const delay = relayDelay(started, performance.now());
					if (!delay) return expired();
					if (!progress || next.mib > progress.mib) {
						clearTimeout(timeout);
						timeout = setTimeout(expired, delay);
					}
					progress = next;
					setBoot(next);
				} else update(e.data);
			}
		}
		window.addEventListener("message", listen);
		async function start() {
			const result = await request();
			if (!current) return;
			if (typeof result === "string") {
				setSource({ cycle, url: result });
				return;
			}
			const response = await fetch(result.wasm, {
				signal: abort.signal,
				cache: "no-store",
				referrerPolicy: "no-referrer",
			});
			if (!response.ok) throw Error("Godot motoru yüklenemedi.");
			wasm = await response.arrayBuffer();
			if (!current) return;
			result.accept?.();
			token = result.token;
			mix = result.mix === true;
			zip = Uint8Array.from(atob(result.zip), (c) => c.charCodeAt(0));
			setSource({ cycle, scene: resource, url: result.url, shelf: result.shelf, target: result.target });
		}
		void start().catch((e: unknown) => fail(e instanceof Error ? e.message : "Godot sahnesine erişilemedi."));

		return () => {
			current = false;
			pauseFrom.current = undefined;
			abort.abort();
			clearTimeout(timeout);
			port.current?.close();
			port.current = undefined;
			window.removeEventListener("message", listen);
		};
	}, [cycle, resource, cancelCheck]);
	useEffect(() => {
		if (feedback) {
			const id = setTimeout(() => setFeedback(""), 4200);
			return () => clearTimeout(id);
		}
	}, [feedback]);
	function send(cmd: Command) {
		if (!["check_changes", "page", "index"].includes(cmd.op)) cancelCheck();
		if (!["place_point", "page", "index"].includes(cmd.op)) placement.cancel();
		if (game) {
			if (scene?.run && outline) {
				if (cmd.op === "mode")
					pauseFrom.current = cmd.id === "inspect" && scene.mode === "play" ? scene.run : undefined;
				const path =
					"id" in cmd ? (outline.tree.ids.get(cmd.id) ?? outline.catalog?.ids.get(cmd.id))?.path : undefined;
				port.current?.postMessage({ channel: "host.1", ...cmd, run: scene.run, rev: outline.rev, path });
			}
			return;
		}
		view.current?.contentWindow?.postMessage({ channel: "host.1", ...cmd }, window.location.origin);
	}
	const tree = useMemo(() => outline?.tree ?? hierarchy(scene?.items ?? []), [outline?.tree, scene?.items]);
	const node = scene?.run !== undefined ? scene.items[0] : tree.ids.get(scene?.selected ?? "");
	function select(id: string, frame = false) {
		if (id === node?.id) setPick((p) => p + 1);
		send({ op: "select", id, frame });
	}
	const playing = scene?.mode === "play";
	function change(cmd: Command) {
		if (game && cmd.op === "set") {
			if (!node?.position || node.id !== cmd.id) return;
			const expected = node.position[["x", "y", "z"].indexOf(cmd.axis)];
			if (expected !== undefined) send({ ...cmd, expected });
			return;
		}
		send(cmd);
	}
	function attachResource(card: ResourceCard) {
		if (
			!game ||
			!scene?.run ||
			playing ||
			binding ||
			error ||
			source?.cycle !== cycle ||
			source.scene !== resource ||
			!source.shelf?.cards.includes(card)
		)
			return;
		append(assetReference(card, scene.run, lang));
	}
	const drag = useResourceDrag(
		!playing && !binding && !error ? scene?.run : undefined,
		sessionKey,
		attachResource,
		placement.drop,
		placement.eligible,
	);
	const nativeLocked = playing || moving || binding || !!checking || drag.dragging;
	// Leaving and returning to Inspect can keep the same runtime ID.
	// Authorize this interval only, not a future panel for that run.
	const guardReload = useRef<{ run: string } | undefined>(undefined);
	useLayoutEffect(() => {
		guardReload.current = nativeLocked || !importRun ? undefined : { run: importRun };
		return () => {
			guardReload.current = undefined;
		};
	}, [importRun, nativeLocked]);
	async function reviewedReload(ticket: string): Promise<DiskIssue | undefined> {
		const guard = guardReload.current;
		if (!game?.native || !guard || guard.run !== importRun) return "expired";
		// Keep the live game until the replacement itself has been checked,
		// not just until the owner clicks the confirmation button.
		const { issue, frame, accept } = await game.native.replacement(ticket);
		if (issue || !frame || !accept) return issue ?? "failed";
		if (guardReload.current !== guard) return "expired";
		guardReload.current = undefined;
		replacement.current = { folder: game.folder, scene: game.scene, cycle: cycle + 1, frame };
		accept();
		reload(cycle + 1);
	}
	function quoteChanges(rows: ChangeRow[]) {
		if (
			!scene ||
			scene.mode !== "inspect" ||
			!rows.length ||
			moving ||
			binding ||
			!!error ||
			source?.cycle !== cycle ||
			source.scene !== resource ||
			check.current
		)
			return;
		waitingFor.current = undefined;
		const request = ++quoteRequest.current;
		setChecking(request);
		check.current = {
			request,
			cycle,
			rev: outline?.rev,
			until: performance.now() + 3000,
			session: sessionKey,
			run: scene.run,
			source: scene.run !== undefined ? scene.resource : "res://relay.tscn",
			rows,
			lang,
		};
		send({ op: "check_changes", request });
	}
	function attach() {
		if (!scene || !node || playing || binding) return;
		if (game && scene.run) {
			const request = ++quoteRequest.current;
			waitingFor.current = { session: sessionKey, request, id: node.id, run: scene.run, lang };
			send({ op: "quote", id: node.id, request });
			return;
		}
		toggleRight(true);
		const reference = { id: node.id, label: node.path, text: quote(scene, node, undefined, lang) };
		if (items.some((item) => item.run === "demo")) append(reference);
		else changePreview([reference]);
	}
	const body = useRef<HTMLDivElement>(null);

	useLayoutEffect(() => {
		if (!body.current) return;
		let initial = true;
		const resize = new ResizeObserver(([entry]) => {
			const width = entry.contentRect.width;
			if (!width) return;
			if (initial) {
				initial = false;
				toggleLeft(width > 705);
				toggleRight(width >= 1164);
			}
			compact(width <= 705 ? 2 : width < 1164 ? 1 : 0);
		});
		resize.observe(body.current);
		return () => resize.disconnect();
	}, []);

	const tools = useRef<HTMLDivElement>(null);
	const reveal = useRef(false);
	const agentButton = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		if (!right || !reveal.current) return;
		reveal.current = false;
		const button = tools.current?.querySelector<HTMLButtonElement>('[data-testid="open-proposal"]:enabled');
		const target = button ?? agentButton.current;
		target?.focus({ preventScroll: true });
		target?.scrollIntoView({ block: "nearest" });
	}, [right]);
	const inspectorButton = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		// inert alone doesn't blur a previously focused cross-origin canvas.
		if (covered && view.current && document.activeElement === view.current)
			(overlay ? agentButton : inspectorButton).current?.focus({ preventScroll: true });
	}, [covered, overlay]);
	return (
		<section className={s.studio} lang={lang} dir="ltr" data-lifting={drag.dragging} aria-labelledby={titleId}>
			<BeforeSwitch.Provider value={navigate}>
				<header className={s.top} data-project={!!game}>
					{onBack && (
						<IconButton type="button" title={t.projects} aria-label={t.projects} onClick={() => navigate(onBack)}>
							<FolderOpenIcon />
						</IconButton>
					)}
					<IconButton
						type="button"
						ref={inspectorButton}
						aria-label={t.inspectorPanel}
						title="Inspector"
						aria-pressed={left}
						onClick={() => {
							if (widthMode === 2 && right) {
								toggleRight(false);
								toggleLeft(true);
							} else toggleLeft((v) => !v);
						}}
					>
						<span className={s.mirror}>
							<DockToRightIcon />
						</span>
					</IconButton>
					<span className={s.brand} id={titleId}>
						Godot Studio
					</span>
					<span className={s.slash}>/</span>
					<span className={s.projectName}>{game?.title ?? "Relay Point"}</span>
					{!game && <small className={s.tag}>DEMO</small>}
					{game?.versions?.(nativeLocked)}
					{game?.native && importRun && (
						<NativePanel
							key={importRun}
							api={game.native}
							folder={game.folder}
							scene={game.scene}
							run={importRun}
							locked={nativeLocked}
							reload={reviewedReload}
						/>
					)}
					<SegmentedControl.Root
						density="compact"
						className={s.modes}
						aria-label={t.mode}
						value={[playing ? "play" : "inspect"]}
						disabled={!scene}
						// Pressing the active item emits []. Play still needs to uncover
						// an already running game after a resize into overlay mode.
						onValueChange={([mode = playing ? "play" : "inspect"]) => {
							if (mode === "inspect") send({ op: "mode", id: "inspect" });
							else if (mode === "play")
								navigate(() => {
									showMove(false);
									if (overlay) toggleRight(false);
									if (widthMode === 2) toggleLeft(false);
									send({ op: "mode", id: "play" });
								});
						}}
					>
						<SegmentedControl.Item value="inspect">
							<Icon name="inspect" />
							Inspect
						</SegmentedControl.Item>
						<SegmentedControl.Item value="play">
							<Icon name="play" />
							Play
						</SegmentedControl.Item>
					</SegmentedControl.Root>
					<IconButton
						type="button"
						aria-label={game ? t.restart : t.reset}
						title={game ? t.restart : t.reset}
						disabled={!scene}
						onClick={() =>
							navigate(() => {
								showMove(false);
								if (game) reload((x) => x + 1);
								else send({ op: "reset" });
							})
						}
					>
						<RestartAltIcon />
					</IconButton>
					{toolbar}
					<IconButton
						type="button"
						data-ready={proposalReady && !right}
						ref={agentButton}
						aria-label={t.agentPanel}
						title={drag.dragging ? t.drop : !right && proposalReady ? t.pendingReview : t.agentPanel}
						data-dropping={drag.dragging}
						{...drag.target}
						aria-pressed={right}
						onClick={() => toggleRight((v) => !v)}
					>
						<DockToRightIcon />
					</IconButton>
				</header>
			</BeforeSwitch.Provider>
			{prompt}
			<div className={s.body} ref={body}>
				{left && (
					<aside className={s.side} inert={widthMode === 2 && right}>
						<div className={s.label}>
							{t.scene} {game ? <span>{t.nodes(outline?.total ?? 0)}</span> : <span>relay.tscn</span>}
						</div>
						{game && (
							<select
								className={`${s.select} ${s.sceneSelect}`}
								aria-label={t.choose}
								value={game.scene}
								onChange={(e) => {
									const value = e.currentTarget.value;
									navigate(() => game.choose(value));
								}}
							>
								{!game.scenes.includes(game.scene) && (
									<option disabled value={game.scene}>
										{game.scene} · {t.missing}
									</option>
								)}
								{game.scenes.map((n) => (
									<option key={n} value={n}>
										{n}
									</option>
								))}
							</select>
						)}

						{scene && (
							<NodeTree
								request={game ? send : undefined}
								rev={outline?.rev}
								catalog={outline?.catalog}
								indexed={outline?.indexed}
								limited={outline?.total === -2}
								tree={tree}
								key={scene.run ?? cycle}
								pick={pick}
								selected={scene.selected}
								playing={playing}
								select={select}
							/>
						)}
						{playing ? (
							<section className={s.details}>
								<div className={s.label}>{game ? t.game : t.objective}</div>
								<p>
									{scene?.run !== undefined
										? t.clickScene
										: scene?.opened
											? t.missionDone
											: scene?.powered
												? t.atGate
												: t.goToCrystal}
								</p>
								<small>{t.back}</small>
							</section>
						) : (
							node && (
								<Details
									key={JSON.stringify([scene?.run, node.id])}
									values={scene?.inspector}
									kids={tree.children.get(node.id) ?? []}
									total={tree.ids.get(node.id)?.count}
									node={node}
									send={change}
									attach={attach}
								/>
							)
						)}
					</aside>
				)}
				<div className={s.stage} inert={covered}>
					<div className={s.sceneBar}>
						<span className={s.dot} data-ready={Boolean(scene && !error)} />
						{!playing && node ? (
							<NodeTrail trail={tree.trail(node.id)} select={select} />
						) : (
							<span>{playing ? t.gameCam : t.inspectCam}</span>
						)}
						<div className={s.spacer} />
						{!playing && (
							<>
								{scene && (
									<VisualTray
										onEmpty={() => undoButton.current?.focus({ preventScroll: true })}
										key={JSON.stringify([cycle, scene.run, sessionKey])}
										changes={scene.changes}
										locked={
											!!checking ||
											binding ||
											moving ||
											!!error ||
											source?.cycle !== cycle ||
											source.scene !== resource
										}
										revert={({ key, stamp }) => send({ op: "revert", key, stamp })}
										quote={quoteChanges}
									/>
								)}
								<IconButton
									type="button"
									data-testid="move-tool"
									aria-pressed={scene?.move === true}
									disabled={scene?.move === undefined}
									aria-label={t.move}
									title={`${t.move} · W — ${t.moveHint}`}
									onClick={() => send({ op: "move", id: scene?.move ? "off" : "on" })}
								>
									<Icon name="move" />
								</IconButton>
								<IconButton
									type="button"
									ref={undoButton}
									data-testid="undo-move"
									onKeyDownCapture={(e) => {
										if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
									}}
									aria-label={t.undo}
									disabled={!scene?.undo}
									title={`${t.undo} · Ctrl / ⌘ Z`}
									onClick={() => send({ op: "undo" })}
								>
									<UndoIcon />
								</IconButton>
								<IconButton
									type="button"
									data-testid="redo-move"
									aria-label={t.redo}
									disabled={!scene?.redo}
									title={`${t.redo} · Ctrl / ⌘ Shift Z`}
									onClick={() => send({ op: "redo" })}
								>
									<span className={s.mirror}>
										<UndoIcon />
									</span>
								</IconButton>
								<IconButton
									type="button"
									title={t.framing}
									aria-label={t.focus}
									disabled={
										!node?.position ||
										(node.readOnly && node.type === "Camera3D") ||
										!!(scene?.run !== undefined && node.layer !== scene.camera)
									}
									onClick={() => send({ op: "focus" })}
								>
									<Icon name="focus" />
								</IconButton>
								<IconButton
									ref={cameraHome}
									type="button"
									title={t.home}
									aria-label={t.home}
									onClick={() => send({ op: "home" })}
								>
									<HomeIcon />
								</IconButton>
							</>
						)}
					</div>
					<div className={s.holder}>
						{!error && source?.cycle === cycle && source.scene === resource && (
							<iframe
								ref={view}
								tabIndex={playing ? -1 : undefined}
								key={source.url}
								src={source.url}
								title={`Godot · ${game?.title ?? "Relay Point"}`}
								sandbox={game ? "allow-scripts" : undefined}
								referrerPolicy="no-referrer"
								allow={game ? undefined : "autoplay"}
							/>
						)}
						{drag.placing && importRun && !covered && (
							<div className={ds.target} data-testid="placement-target" {...drag.sceneTarget}>
								<span>{source?.target?.kind === "Sprite3D" ? t.sceneDrop3d : t.sceneDrop2d}</span>
							</div>
						)}
						{!error && !scene && (
							<output className={s.loading}>
								<WorkingMark working />
								{!resource && boot ? t.relayLoading(boot.mib, boot.phase === "buffer") : t.loading}
							</output>
						)}
						{error && (
							<div className={s.cover}>
								<ErrorLine text={localizeIssue(error, lang)} />
								<Button
									type="button"
									onClick={() => {
										setError("");
										setScene(undefined);
										showMove(false);
										reload((x) => x + 1);
									}}
								>
									{t.retry}
								</Button>
							</div>
						)}
						{moving && !playing && !covered && (
							<output className={s.toast} data-testid="moving">
								{t.moveKeys}
							</output>
						)}
						{!moving && feedback && !covered && <output className={s.toast}>{t.notices[feedback]}</output>}
					</div>
					{game && (
						<div className={s.assetStrip}>
							{scene?.run &&
								!playing &&
								!error &&
								source?.cycle === cycle &&
								source.scene === resource &&
								!!source.shelf?.cards.length && (
									<AssetBrowser
										key={source.url}
										shelf={source.shelf}
										scene={game.scene}
										blocked={binding}
										start={drag.start}
										clear={drag.clear}
										quote={attachResource}
										place={placement.choose}
										eligible={placement.eligible}
									/>
								)}
							{game.png && (
								<PngImport
									key={game.folder}
									api={game.png}
									folder={game.folder}
									scene={game.scene}
									run={importRun}
									placement={placement.placement}
									onPlacementReady={placement.setReady}
									target={source?.target}
									locked={
										playing ||
										moving ||
										binding ||
										!!checking ||
										// A replacement pack may already have been read, but lacks a
										// run to invalidate. Defer receipt actions until ready or failed.
										(!error && (!scene?.run || source?.scene !== resource || source?.cycle !== cycle))
									}
									reload={() => reload((x) => x + 1)}
								/>
							)}
						</div>
					)}
					{(tips || (playing && !game)) && (
						<div className={s.help}>
							{game
								? playing
									? t.playHelp
									: scene?.run !== undefined && scene.camera === "3d"
										? t.orbitHelp
										: t.panHelp
								: playing
									? t.demoHelp
									: t.orbitHelp}
						</div>
					)}
				</div>
				{feedback && covered && <output className={s.toast}>{feedback && t.notices[feedback]}</output>}
				{covered && (
					<button
						type="button"
						className={s.dismissOverlay}
						data-agent={overlay}
						tabIndex={-1}
						aria-label={overlay ? t.closeAgent : t.closeInspector}
						onClick={() => (overlay ? toggleRight(false) : toggleLeft(false))}
					/>
				)}
				<aside hidden={!right} className={s.agent} data-testid="agent-panel" {...drag.target}>
					{drag.dragging && <div className={s.dropHint}>{t.dropHint}</div>}
					<div className={s.agentTools} ref={tools}>
						{agent && draft && (
							<QuotePreview
								key={sessionKey}
								items={items}
								run={game ? scene?.run : "demo"}
								target={game?.destination}
								busy={binding || !!checking}
								notice={heldDraft?.notice}
								change={(next) => {
									// The dialog trigger unmounts with the last quote.
									if (!next.length) agentButton.current?.focus({ preventScroll: true });
									changePreview(next);
								}}
								bind={game?.createBound ? bindPreview : undefined}
								insert={() => {
									if (onQuote?.(draft)) {
										changePreview([]);
										setFeedback("added");
									} else setFeedback("mismatch");
								}}
							/>
						)}
						{game?.createBound && !draft && !playing && (
							<div className={s.reviewBar}>
								<strong>{t.review}</strong>
								<Button
									pending={binding}
									hierarchy="secondary"
									density="compact"
									onClick={async () => {
										if (binding || !game?.createBound) return;
										lock(true);
										try {
											if (!(await game.createBound())) setFeedback("noSession");
										} catch {
											setFeedback("noSession");
										} finally {
											lock(false);
										}
									}}
								>
									{t.openSession}
								</Button>
							</div>
						)}
						<ReportReview.Provider value={reportReview}>
							{framePanel?.(!playing && scene?.run ? scene.run : "", frameCandidate(items, scene?.run), () => {
								if (game && !game.scenes.includes(game.scene) && game.scenes[0]) game.choose(game.scenes[0]);
								else reload((x) => x + 1);
							})}
						</ReportReview.Provider>
					</div>
					{agent ?? <Notebook notice={heldDraft?.notice} value={draft} onClear={() => changePreview([])} />}
				</aside>
			</div>
			<footer className={s.foot}>
				<span>{game ? t.reviewWarning : t.demoWarning}</span>
				<span hidden={!tips}>{engineLabel}</span>
				<output hidden={!tips} aria-live="off" ref={meter} />
				<div className={s.spacer} />
				{!right && proposalReady && (
					<Button
						data-testid="pending-indicator"
						density="compact"
						hierarchy="secondary"
						onClick={() => {
							reveal.current = true;
							toggleRight(true);
						}}
					>
						{t.pendingReview}
					</Button>
				)}
				<Button density="compact" hierarchy="tertiary" aria-pressed={tips} onClick={() => showTips(!tips)}>
					{t.shortcuts}
				</Button>
			</footer>
		</section>
	);
}
