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
import { type ReactNode, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AssetBrowser } from "./asset-browser.tsx";
import { sharedFrame } from "./context.ts";
import { hierarchy } from "./hierarchy.ts";
import { ChildPicker, NodeTrail, NodeTree } from "./node-tree.tsx";
import { sceneFeed, type TreeView } from "./outline.ts";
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
} from "./references.ts";
import type { ResourceCard, ResourceShelf } from "./resource-cards.ts";
import { useResourceDrag } from "./resource-drag.ts";
import s from "./studio.module.css";
export type Preview = { url: string; wasm: string; token: string; zip: string; shelf?: ResourceShelf };
export type Game = {
	destination: string;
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
	total,
	kids,
	node,
	send,
	attach,
	undo,
	hasUndo,
}: {
	node: SceneItem;
	kids: SceneItem[];
	total?: number;
	send: (c: Command) => void;
	attach: () => void;
	undo: () => void;
	hasUndo: boolean;
}) {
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
					<legend>Konum · dünya</legend>
					{(["x", "y", "z"] as const).slice(0, node.position.length).map((axis, i) => (
						<Field.Root data-axis={axis} key={axis}>
							<Field.Label>
								{axis.toUpperCase()}
								<span className={s.srOnly}> konumu</span>
							</Field.Label>
							<Field.Control
								aria-label={`${axis.toUpperCase()} konumu`}
								key={node.id + axis + numeric(node.position?.[i])}
								type="number"
								readOnly={node.readOnly}
								title={node.readOnly ? "Demo · salt okunur" : undefined}
								min={node.layer ? -1000000 : -6}
								max={node.layer ? 1000000 : 6}
								step={0.1}
								defaultValue={numeric(node.position?.[i])}
								onKeyDown={(e) => {
									if (!(e.currentTarget instanceof HTMLInputElement)) return;
									if (e.key === "Enter") e.currentTarget.blur();
									if (e.key === "Escape") {
										e.currentTarget.value = String(numeric(node.position?.[i]));
										e.currentTarget.blur();
									}
								}}
								onBlur={(e) => {
									if (!(e.currentTarget instanceof HTMLInputElement)) return;
									const n = e.currentTarget.valueAsNumber;
									if (!Number.isFinite(n) || Math.abs(n) > (node.layer ? 1000000 : 6)) {
										e.currentTarget.value = String(numeric(node.position?.[i]));
										return;
									}
									if (!node.readOnly && n !== numeric(node.position?.[i]))
										send({ op: "set", id: node.id, axis, value: n });
								}}
							/>
						</Field.Root>
					))}
				</fieldset>
			)}
			<Stack className={s.quoteActions} gap="small" align="stretch">
				<Button hierarchy="secondary" onClick={attach} iconStart={<Icon name="quote" />}>
					Alıntıla
				</Button>
				{hasUndo && (
					<Button density="compact" hierarchy="tertiary" onClick={undo} iconStart={<UndoIcon />}>
						Son konumu geri al
					</Button>
				)}
			</Stack>
			<dl data-selectable="">
				<dt>Node</dt>
				<dd>{node.path}</dd>
				{node.rect && (
					<>
						<dt>Arayüz · px</dt>
						<dd>
							{node.rect[0]}, {node.rect[1]} · {node.rect[2]} × {node.rect[3]}
						</dd>
					</>
				)}
				<dt>Sahne</dt>
				<dd>{node.runtimeOnly ? "Yalnızca bu karede" : node.source || "Kaynak doğrulanmadı"}</dd>
				{(node.script || node.controller) && (
					<>
						<dt>{node.script ? "Script" : "Sahne kodu"}</dt>
						<dd>{node.script || node.controller}</dd>
					</>
				)}
				{node.origin && node.origin !== node.path && (
					<>
						<dt>Sahne örneği</dt>
						<dd>{node.origin}</dd>
					</>
				)}
				{node.links?.length ? (
					<>
						<dt>Sinyaller</dt>
						<dd>{node.links.join(" · ")}</dd>
					</>
				) : null}
			</dl>
		</section>
	);
}

function Notebook({ value, onClear }: { value: string; onClear: () => void }) {
	const [note, setNote] = useState("");
	const [result, setResult] = useState("");
	const combined = [value, note].filter(Boolean).join("\n\n");
	useEffect(() => {
		if (value) setResult("");
	}, [value]);
	return (
		<section className={s.book}>
			<div className={s.label}>Agent taslağı</div>
			{value ? (
				<>
					<pre data-selectable="" data-testid="draft">
						{value}
					</pre>
					<Button density="compact" hierarchy="tertiary" onClick={onClear}>
						Alıntıyı kaldır
					</Button>
				</>
			) : (
				<p>
					Bir nesne seçip <b>Alıntıla</b> ile o andaki bilgilerini buraya ekle.
				</p>
			)}
			<div className={s.composer}>
				<TextArea
					aria-label="Not"
					value={note}
					onChange={(e) => {
						setNote(e.target.value);
						setResult("");
					}}
					placeholder="Bu nesnede neyi değiştirmek istiyorsun?"
				/>
				<Button
					type="button"
					iconStart={<Icon name="copy" />}
					disabled={!combined}
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(combined);
							setResult("Kopyalandı");
						} catch {
							setResult("Elle kopyala");
						}
					}}
				>
					{result || "Taslağı kopyala"}
				</Button>
			</div>
			<small>Yerel önizleme · Pi’a bağlı değil. Hiçbir mesaj gönderilmez.</small>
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
}: {
	framePanel?: (run: string, body: string | undefined, reopen: () => void) => ReactNode;
	frameUrl: string | (() => Promise<string>);
	game?: Game;
	onBack?: () => void;
	sessionKey?: string;
	engineLabel?: string;
	agent?: ReactNode;
	onQuote?: (text: string) => boolean;
}) {
	const [scene, setScene] = useState<Scene>();
	const [outline, showOutline] = useState<TreeView>();
	const quoteRequest = useRef(0);
	const waitingFor = useRef<{ request: number; session?: string; run: string; id: string } | undefined>(undefined);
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
			text: quote(snapshot, item, game?.title),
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
	}, [sessionKey, scene?.mode, binding]);
	function changePreview(nextItems: PreviewList) {
		waitingFor.current = undefined;
		saveDraft((old) => {
			const next = new Map(old);
			if (nextItems.length) next.set(sessionKey, { items: nextItems });
			else next.delete(sessionKey);
			return next;
		});
	}
	function append(item: Reference) {
		if (item.text.length > MAX_TEXT) {
			setFeedback("Alıntı 32.000 karakteri aşıyor.");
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
				setFeedback("Oturum açılamadı. Önizleme korunuyor.");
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
			setFeedback("Oturum açılamadı. Önizleme korunuyor.");
		} finally {
			lock(false);
		}
	}
	const [left, toggleLeft] = useState(() => window.innerWidth > 705);
	const [right, toggleRight] = useState(() => window.innerWidth > 1110);
	const [error, setError] = useState("");
	const [cycle, reload] = useState(0);
	const [history, setHistory] = useState<Command[]>([]);
	const [pick, setPick] = useState(0);
	const [feedback, setFeedback] = useState("");
	const view = useRef<HTMLIFrameElement>(null);
	const cameraHome = useRef<HTMLButtonElement>(null);
	const titleId = useId();
	const request = useEffectEvent(
		async (): Promise<Preview | string> =>
			game ? game.open() : typeof frameUrl === "string" ? frameUrl : frameUrl(),
	);
	const [source, setSource] = useState<{ cycle: number; scene?: string; url: string; shelf?: ResourceShelf }>();
	const port = useRef<MessagePort | undefined>(undefined);
	const resource = game?.scene;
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
			token: string | undefined,
			wasm: ArrayBuffer | undefined,
			zip: Uint8Array | undefined;
		setSource(undefined);
		setScene(undefined);
		showOutline(undefined);
		waitingFor.current = undefined;
		let feed: ReturnType<typeof sceneFeed> | undefined;
		setHistory([]);
		if (meter.current) meter.current.textContent = "";
		setError("");
		setFeedback("");
		setPick(0);
		let structure: SceneItem[] | undefined;
		const abort = new AbortController();
		function fail(detail: string) {
			if (current) {
				loaded = true;
				setError(detail);
				setScene(undefined);
				setHistory([]);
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
			let msg: ReturnType<typeof decode>;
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
				msg = update.state;
			} else msg = decode(data, token);
			if (!msg) return;
			if (msg.type === "scene") {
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
				if (msg.run !== undefined && msg.status) {
					const notice: Record<string, string> = {
						ambiguous_2d: "Birden fazla hedef var. Sahne ağacından seç.",
						gone: "Bu nesne artık sahnede değil.",
						conflict: "Konum başka yerde değişti. Üzerine yazılmadı.",
						stale: "Sahne ağacı değişti. Güncel hedefi tekrar seç.",
						deep: "Bu dal 128 katmandan daha derin.",
						stale_pointer: "Fareyi nesneye getirip tekrar tıkla.",
						foreign_ui: "Bu arayüz sahnenin dışında.",
					};
					if (Object.hasOwn(notice, msg.status)) setFeedback(notice[msg.status]);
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
				channel.postMessage({ op: "load", token, wasm, zip: zip.buffer }, [wasm, zip.buffer]);
				zip = undefined;
				wasm = undefined;
			} else if (e.origin === window.location.origin) update(e.data);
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
			token = result.token;
			zip = Uint8Array.from(atob(result.zip), (c) => c.charCodeAt(0));
			setSource({ cycle, scene: resource, url: result.url, shelf: result.shelf });
		}
		void start().catch((e: unknown) => fail(e instanceof Error ? e.message : "Godot sahnesine erişilemedi."));
		const timeout = setTimeout(() => {
			if (!loaded) fail("Motor yanıt vermedi. WebGL 2 ve sahne dosyalarını kontrol edin.");
		}, 30000);
		return () => {
			current = false;
			pauseFrom.current = undefined;
			abort.abort();
			clearTimeout(timeout);
			port.current?.close();
			port.current = undefined;
			window.removeEventListener("message", listen);
		};
	}, [cycle, resource]);
	useEffect(() => {
		if (feedback) {
			const id = setTimeout(() => setFeedback(""), 4200);
			return () => clearTimeout(id);
		}
	}, [feedback]);
	function send(cmd: Command) {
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
	function select(id: string) {
		if (id === node?.id) setPick((p) => p + 1);
		send({ op: "select", id });
	}
	const playing = scene?.mode === "play";
	function change(cmd: Command) {
		if (game && cmd.op === "set") {
			if (!node?.position || node.id !== cmd.id) return;
			const expected = node.position[["x", "y", "z"].indexOf(cmd.axis)];
			if (expected !== undefined) send({ ...cmd, expected });
			return;
		}
		if (!game && cmd.op === "set" && node?.position) {
			const value = node.position[["x", "y", "z"].indexOf(cmd.axis)];
			if (value !== undefined) setHistory((log) => [...log.slice(-29), { ...cmd, value }]);
		}
		send(cmd);
	}
	function undo() {
		if (game) {
			send({ op: "undo" });
			return;
		}
		const last = history.at(-1);
		if (!last || last.op !== "set") return;
		send({ op: "select", id: last.id });
		send(last);
		setHistory((h) => h.slice(0, -1));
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
		append(assetReference(card, scene.run));
	}
	const drag = useResourceDrag(!playing && !binding && !error ? scene?.run : undefined, sessionKey, attachResource);
	function attach() {
		if (!scene || !node || playing || binding) return;
		if (game && scene.run) {
			const request = ++quoteRequest.current;
			waitingFor.current = { session: sessionKey, request, id: node.id, run: scene.run };
			send({ op: "quote", id: node.id, request });
			return;
		}
		toggleRight(true);
		changePreview([{ id: node.id, label: node.path, text: quote(scene, node) }]);
	}
	const body = useRef<HTMLDivElement>(null);
	const [widthMode, compact] = useState(0);
	useLayoutEffect(() => {
		if (!body.current) return;
		let initial = true;
		const resize = new ResizeObserver(([entry]) => {
			const width = entry.contentRect.width;
			if (!width) return;
			if (initial) {
				initial = false;
				toggleLeft(width > 705);
				toggleRight(width > 1110);
			}
			compact(width <= 705 ? 2 : width <= 980 ? 1 : 0);
		});
		resize.observe(body.current);
		return () => resize.disconnect();
	}, []);
	const overlay = right && widthMode > 0;
	const covered = overlay || (widthMode === 2 && left);
	const agentButton = useRef<HTMLButtonElement>(null);
	const inspectorButton = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		// inert alone doesn't blur a previously focused cross-origin canvas.
		if (covered && view.current && document.activeElement === view.current)
			(overlay ? agentButton : inspectorButton).current?.focus({ preventScroll: true });
	}, [covered, overlay]);
	return (
		<section className={s.studio} data-lifting={drag.dragging} aria-labelledby={titleId}>
			<header className={s.top}>
				{onBack && (
					<IconButton type="button" title="Projeler" aria-label="Projeler" onClick={onBack}>
						<FolderOpenIcon />
					</IconButton>
				)}
				<IconButton
					type="button"
					ref={inspectorButton}
					aria-label="Inspector paneli"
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
				<SegmentedControl.Root
					density="compact"
					className={s.modes}
					aria-label="Çalışma modu"
					value={[playing ? "play" : "inspect"]}
					disabled={!scene}
					// Pressing the active item emits []. Play still needs to uncover
					// an already running game after a resize into overlay mode.
					onValueChange={([mode = playing ? "play" : "inspect"]) => {
						if (mode === "inspect") send({ op: "mode", id: "inspect" });
						else if (mode === "play") {
							setHistory([]);
							if (overlay) toggleRight(false);
							if (widthMode === 2) toggleLeft(false);
							send({ op: "mode", id: "play" });
						}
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
					aria-label={game ? "Önizlemeyi yeniden başlat" : "Oyuncuyu sıfırla"}
					title={game ? "Önizlemeyi yeniden başlat" : "Oyuncuyu sıfırla"}
					disabled={!scene}
					onClick={() => {
						setHistory([]);
						if (game) reload((x) => x + 1);
						else send({ op: "reset" });
					}}
				>
					<RestartAltIcon />
				</IconButton>
				<IconButton
					type="button"
					ref={agentButton}
					aria-label="Agent paneli"
					title={drag.dragging ? "Alıntı önizlemesine bırak" : "Agent"}
					data-dropping={drag.dragging}
					{...drag.target}
					aria-pressed={right}
					onClick={() => toggleRight((v) => !v)}
				>
					<DockToRightIcon />
				</IconButton>
			</header>
			<div className={s.body} ref={body}>
				{left && (
					<aside className={s.side} inert={widthMode === 2 && right}>
						<div className={s.label}>
							Sahne{" "}
							{game ? (
								<span>
									{outline
										? outline.total === -2
											? "20.000+"
											: outline.total === -1
												? "…"
												: outline.total
										: 0}{" "}
									düğüm
								</span>
							) : (
								<span>relay.tscn</span>
							)}
						</div>
						{game && (
							<select
								className={`${s.select} ${s.sceneSelect}`}
								aria-label="Sahne seç"
								value={game.scene}
								onChange={(e) => game.choose(e.currentTarget.value)}
							>
								{!game.scenes.includes(game.scene) && (
									<option disabled value={game.scene}>
										{game.scene} · diskte yok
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
								<div className={s.label}>{game ? "Oyun" : "Görev"}</div>
								<p>
									{scene?.run !== undefined
										? "Kontrol oyunda. Klavye için sahneye tıkla."
										: scene?.opened
											? "Geçit açıldı. Görev tamamlandı."
											: scene?.powered
												? "Geçide yaklaş ve E’ye bas."
												: "WASD ile gezgini turuncu kristale götür."}
								</p>
								<small>Sahneyi düzenlemek için Inspect’e dön.</small>
							</section>
						) : (
							node && (
								<Details
									kids={tree.children.get(node.id) ?? []}
									total={tree.ids.get(node.id)?.count}
									node={node}
									send={change}
									attach={attach}
									undo={undo}
									hasUndo={scene?.run !== undefined ? scene.undo : history.length > 0}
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
							<span>{playing ? "Oyun kamerası" : "İnceleme kamerası"}</span>
						)}
						<div className={s.spacer} />
						{!playing && (
							<>
								<IconButton
									type="button"
									title="Seçime odaklan"
									aria-label="Seçime odaklan"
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
									title="Kamera başlangıcı"
									aria-label="Kamera başlangıcı"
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
						{!error && !scene && (
							<output className={s.loading}>
								<WorkingMark working />
								Godot hazırlanıyor…
							</output>
						)}
						{error && (
							<div className={s.cover}>
								<ErrorLine text={error} />
								<Button
									type="button"
									onClick={() => {
										setError("");
										setScene(undefined);
										setHistory([]);
										reload((x) => x + 1);
									}}
								>
									Tekrar dene
								</Button>
							</div>
						)}
						{feedback && !covered && <output className={s.toast}>{feedback}</output>}
					</div>
					{game &&
						scene?.run &&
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
							/>
						)}
					<div className={s.help}>
						{game
							? playing
								? "Klavye için sahneye tıkla · Inspect ile duraklat"
								: scene?.run !== undefined && scene.camera === "3d"
									? "Tıkla   Seç    ·    Orta tuş   Döndür    ·    Sağ + WASD   Gezin    ·    Tekerlek   Yaklaş"
									: "Tıkla   Seç    ·    Orta tuş   Kaydır    ·    Tekerlek   Yaklaş"
							: playing
								? "WASD   Hareket    ·    E   Geçidi aç"
								: "Tıkla   Seç    ·    Orta tuş   Döndür    ·    Sağ + WASD   Gezin    ·    Tekerlek   Yaklaş"}
					</div>
				</div>
				{feedback && covered && <output className={s.toast}>{feedback}</output>}
				{covered && (
					<button
						type="button"
						className={s.dismissOverlay}
						data-agent={overlay}
						tabIndex={-1}
						aria-label={overlay ? "Agent panelini kapat" : "Inspector panelini kapat"}
						onClick={() => (overlay ? toggleRight(false) : toggleLeft(false))}
					/>
				)}
				<aside hidden={!right} className={s.agent} data-testid="agent-panel" {...drag.target}>
					{drag.dragging && <div className={s.dropHint}>Alıntı önizlemesine bırak · Mesaj gönderilmez</div>}
					<div className={s.agentTools}>
						{agent && draft && (
							<QuotePreview
								key={sessionKey}
								items={items}
								run={scene?.run}
								target={game?.destination}
								busy={binding}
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
										setFeedback("Pi taslağına eklendi. Göndermek sana ait.");
									} else
										setFeedback(
											"Hedef hazır değil veya klasörü farklı. Bu proje klasöründeki bir oturum seç.",
										);
								}}
							/>
						)}
						{game?.createBound && !draft && !playing && (
							<div className={s.reviewBar}>
								<strong>Proje Review</strong>
								<Button
									pending={binding}
									hierarchy="secondary"
									density="compact"
									onClick={async () => {
										if (binding || !game?.createBound) return;
										lock(true);
										try {
											if (!(await game.createBound())) setFeedback("Oturum açılamadı.");
										} catch {
											setFeedback("Oturum açılamadı.");
										} finally {
											lock(false);
										}
									}}
								>
									Boş oturum aç
								</Button>
							</div>
						)}
						{framePanel?.(!playing && scene?.run ? scene.run : "", frameCandidate(items, scene?.run), () => {
							if (game && !game.scenes.includes(game.scene) && game.scenes[0]) game.choose(game.scenes[0]);
							else reload((x) => x + 1);
						})}
					</div>
					{agent ?? <Notebook value={draft} onClear={() => changePreview([])} />}
				</aside>
			</div>
			<footer className={s.foot}>
				<span>{engineLabel}</span>
				<span>
					{game ? "Inspector geçici · Review onayı dosyaya yazar" : "Geçici sahne · Değişiklikler kaydedilmez"}
				</span>
				<output ref={meter} />
			</footer>
		</section>
	);
}
