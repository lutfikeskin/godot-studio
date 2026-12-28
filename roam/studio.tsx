import { type ReactNode, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";
import { AssetBrowser } from "./asset-browser.tsx";
import { sharedFrame } from "./context.ts";
import { hierarchy } from "./hierarchy.ts";
import { ChildPicker, NodeTrail, NodeTree } from "./node-tree.tsx";
import { sceneFeed, type TreeView } from "./outline.ts";
import { type Command, decode, quote, type Runtime, type Scene, type SceneItem } from "./protocol.ts";
import type { ResourceCard, ResourceShelf } from "./resource-cards.ts";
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
	cube: "M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5",
	play: "M7 4v16l13-8L7 4Z",
	inspect: "M4 3 20 13l-7 1-4 7L4 3Z",
	home: "M4 11 12 4l8 7v9h-6v-6h-4v6H4Z",
	focus: "M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
	quote: "M4 7h6v6l-5 5 2-5H4zm10 0h6v6l-5 5 2-5h-3z",
	reset: "M3 5v6h6M4 11a8 8 0 1 1 2 7",
	left: "M3 4h18v16H3ZM9 4v16",
	right: "M3 4h18v16H3Zm12 0v16",
	hud: "M3 5h18v14H3ZM7 9h10M7 13h6",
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
			<div className={s.item}>
				<strong>{node.name}</strong>
				<span>{node.type}</span>
			</div>
			{node.position && (
				<fieldset className={s.axes}>
					<legend>Konum · dünya</legend>
					{(["x", "y", "z"] as const).slice(0, node.position.length).map((axis, i) => (
						<label key={axis}>
							{axis.toUpperCase()}
							<input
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
									if (e.key === "Enter") e.currentTarget.blur();
									if (e.key === "Escape") {
										e.currentTarget.value = String(numeric(node.position?.[i]));
										e.currentTarget.blur();
									}
								}}
								onBlur={(e) => {
									const n = e.currentTarget.valueAsNumber;
									if (!Number.isFinite(n) || Math.abs(n) > (node.layer ? 1000000 : 6)) {
										e.currentTarget.value = String(numeric(node.position?.[i]));
										return;
									}
									if (!node.readOnly && n !== numeric(node.position?.[i]))
										send({ op: "set", id: node.id, axis, value: n });
								}}
							/>
						</label>
					))}
				</fieldset>
			)}
			<div className={s.quoteActions}>
				<button type="button" className={s.primary} onClick={attach}>
					<Icon name="quote" />
					Alıntıla
				</button>
				{hasUndo && (
					<button type="button" onClick={undo}>
						<Icon name="reset" />
						Son konumu geri al
					</button>
				)}
			</div>
			<dl>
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
					<pre data-testid="draft">{value}</pre>
					<button type="button" onClick={onClear}>
						Alıntıyı kaldır
					</button>
				</>
			) : (
				<p>
					Bir nesne seçip <b>Alıntıla</b> ile o andaki bilgilerini buraya ekle.
				</p>
			)}
			<div className={s.composer}>
				<textarea
					aria-label="Not"
					value={note}
					onChange={(e) => {
						setNote(e.target.value);
						setResult("");
					}}
					placeholder="Bu nesnede neyi değiştirmek istiyorsun?"
				/>
				<button
					type="button"
					className={s.primary}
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
					<Icon name="copy" />
					{result || "Taslağı kopyala"}
				</button>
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
		setDraft(quote(snapshot, item, game?.title), sharedFrame(snapshot, item));
		toggleRight(true);
	});
	const meter = useRef<HTMLOutputElement>(null);
	type Pending = { text: string; run?: string; body?: string; asset?: boolean };
	const [pending, saveDraft] = useState(() => new Map<string | undefined, Pending>());
	const heldDraft = pending.get(sessionKey);
	const draft = heldDraft?.text ?? "";
	const [binding, lock] = useState(false);
	function setDraft(text: string, body?: string, asset = false) {
		saveDraft((old) => {
			const next = new Map(old);
			if (text) next.set(sessionKey, { text, run: scene?.run, body, asset });
			else next.delete(sessionKey);
			return next;
		});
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
	const titleId = useId();
	const request = useEffectEvent(
		async (): Promise<Preview | string> =>
			game ? game.open() : typeof frameUrl === "string" ? frameUrl : frameUrl(),
	);
	const [source, setSource] = useState<{ cycle: number; scene?: string; url: string; shelf?: ResourceShelf }>();
	const port = useRef<MessagePort | undefined>(undefined);
	const resource = game?.scene;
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
		if (!game || !scene?.run || playing || draft || binding || !source?.shelf?.cards.includes(card)) return;
		// A resource reference is only inert, immutable text. Invalidate any
		// in-flight node quote. Never attach a frame grant or include source bytes.
		waitingFor.current = undefined;
		const reference = JSON.stringify(
			{ resource: `res://${card.key}`, kind: card.kind, bytes: card.bytes, sha256: card.sha256 },
			null,
			2,
		);
		setDraft(
			`Godot Studio · Varlık referansı (açılış anı)\n${reference}\nYalnız referans · dosya içeriği veya erişim izni eklenmedi.`,
			undefined,
			true,
		);
		toggleRight(true);
	}
	function attach() {
		if (heldDraft?.asset) {
			setFeedback("Önce varlık alıntısını taslağa ekle veya kaldır.");
			toggleRight(true);
			return;
		}
		if (!scene || !node) return;
		if (game && scene.run) {
			const request = ++quoteRequest.current;
			waitingFor.current = { session: sessionKey, request, id: node.id, run: scene.run };
			send({ op: "quote", id: node.id, request });
			return;
		}
		toggleRight(true);
		setDraft(quote(scene, node));
	}
	return (
		<section className={s.studio} aria-labelledby={titleId}>
			<header className={s.top}>
				{onBack && (
					<button type="button" title="Projeler" aria-label="Projeler" onClick={onBack}>
						<Icon name="home" />
					</button>
				)}
				<button
					type="button"
					aria-label="Inspector paneli"
					title="Inspector"
					aria-pressed={left}
					onClick={() => toggleLeft((v) => !v)}
				>
					<Icon name="left" />
				</button>
				<span className={s.brand} id={titleId}>
					Godot Studio
				</span>
				<span className={s.slash}>/</span>
				<span className={s.projectName}>{game?.title ?? "Relay Point"}</span>
				{!game && <small className={s.tag}>DEMO</small>}
				<div className={s.modes}>
					<button
						type="button"
						aria-pressed={!playing}
						disabled={!scene}
						onClick={() => send({ op: "mode", id: "inspect" })}
					>
						<Icon name="inspect" />
						Inspect
					</button>
					<button
						type="button"
						aria-pressed={playing}
						disabled={!scene}
						onClick={() => {
							setHistory([]);
							send({ op: "mode", id: "play" });
						}}
					>
						<Icon name="play" />
						Play
					</button>
				</div>
				<button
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
					<Icon name="reset" />
				</button>
				<button
					type="button"
					aria-label="Agent paneli"
					title="Agent"
					aria-pressed={right}
					onClick={() => toggleRight((v) => !v)}
				>
					<Icon name="right" />
				</button>
			</header>
			<div className={s.body}>
				{left && (
					<aside className={s.side}>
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
								className={s.sceneSelect}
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
				<div className={s.stage}>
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
								<button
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
								</button>
								<button
									type="button"
									title="Kamera başlangıcı"
									aria-label="Kamera başlangıcı"
									onClick={() => send({ op: "home" })}
								>
									<Icon name="home" />
								</button>
							</>
						)}
					</div>
					<div className={s.holder}>
						{!error && source?.cycle === cycle && source.scene === resource && (
							<iframe
								ref={view}
								key={source.url}
								src={source.url}
								title={`Godot · ${game?.title ?? "Relay Point"}`}
								sandbox={game ? "allow-scripts" : undefined}
								referrerPolicy="no-referrer"
								allow={game ? undefined : "autoplay"}
							/>
						)}
						{!error && !scene && <div className={s.loading}>Godot hazırlanıyor…</div>}
						{error && (
							<div className={s.cover}>
								<p>{error}</p>
								<button
									type="button"
									onClick={() => {
										setError("");
										setScene(undefined);
										setHistory([]);
										reload((x) => x + 1);
									}}
								>
									Tekrar dene
								</button>
							</div>
						)}
						{feedback && <output className={s.toast}>{feedback}</output>}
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
								blocked={!!draft || binding}
								quote={attachResource}
							/>
						)}
					<div className={s.help}>
						{game
							? playing
								? "Oyunun kendi kontrolleri · Inspect ile duraklat"
								: scene?.run !== undefined && scene.camera === "3d"
									? "Tıkla   Seç    ·    Orta tuş   Döndür    ·    Sağ + WASD   Gezin    ·    Tekerlek   Yaklaş"
									: "Tıkla   Seç    ·    Orta tuş   Kaydır    ·    Tekerlek   Yaklaş"
							: playing
								? "WASD   Hareket    ·    E   Geçidi aç"
								: "Tıkla   Seç    ·    Orta tuş   Döndür    ·    Sağ + WASD   Gezin    ·    Tekerlek   Yaklaş"}
					</div>
				</div>
				<aside hidden={!right} className={s.agent}>
					{agent && draft && (
						<section className={s.pending}>
							<div className={s.label}>Alıntı önizlemesi</div>
							{game && <small>Hedef: {game.destination}</small>}
							<pre data-testid="quote-preview">{draft}</pre>
							{game?.createBound ? (
								<>
									<small>
										Yeni sohbetin klasörü değişebilir. Alıntı için projeye bağlı boş bir oturum aç. Mevcut
										yazı taşınmaz.
									</small>
									<button type="button" disabled={binding} onClick={bindPreview}>
										Projeye bağlı oturum aç
									</button>
								</>
							) : (
								<button
									data-add-quote=""
									type="button"
									onClick={() => {
										if (onQuote?.(draft)) {
											setDraft("");
											setFeedback("Pi taslağına eklendi. Göndermek sana ait.");
										} else
											setFeedback(
												"Hedef hazır değil veya klasörü farklı. Bu proje klasöründeki bir oturum seç.",
											);
									}}
								>
									Taslağa ekle
								</button>
							)}
							<button type="button" disabled={binding} onClick={() => setDraft("")}>
								Kaldır
							</button>
						</section>
					)}
					{game?.createBound && !draft && !playing && (
						<div className={s.reviewBar}>
							<strong>Proje Review</strong>
							<button
								type="button"
								disabled={binding}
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
							</button>
						</div>
					)}
					{framePanel?.(
						!playing && scene?.run ? scene.run : "",
						heldDraft?.run === scene?.run ? heldDraft?.body : undefined,
						() => {
							if (game && !game.scenes.includes(game.scene) && game.scenes[0]) game.choose(game.scenes[0]);
							else reload((x) => x + 1);
						},
					)}
					{agent ?? <Notebook value={draft} onClear={() => setDraft("")} />}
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
