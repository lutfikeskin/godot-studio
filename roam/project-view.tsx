import {
	Button,
	Checkbox,
	Field,
	Fieldset,
	IconButton,
	Input,
	SegmentedControl,
	SelectionControlAndLabel,
	Stack,
} from "@earendil-works/elanor-react";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ArrowBackIcon,
	ChatBubbleIcon,
	ChevronRightIcon,
	ChoiceRow,
	ErrorLine,
	FolderIcon,
	FolderOpenIcon,
	HistoryIcon,
	LayersIcon,
	LockIcon,
	RowList,
	RowNote,
	SearchIcon,
	ShapesIcon,
	TitleRow,
	useAction,
	useHeld,
	useRolePlaces,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import s from "./library.module.css";
import { Library, type ProjectInfo } from "./projects.ts";
import shell from "./studio.module.css";
import type { Game } from "./studio.tsx";

const CONTAINERS = { containers: true } as const;
const ALL = {};
const DEVICES = { kind: ThisDevice } as const;
const READ = [] as const;
type Recent = { id: WorkspaceId; scene: string; session?: SessionId };
type Found = { id: WorkspaceId; name: string; folder: string };
type LocationReport = (id: WorkspaceId, location: Location | null | "failed") => void;
type Edition = { machine: string; info: ProjectInfo; id: WorkspaceId; scene: string; last?: SessionId };
type Panel = {
	place: WorkspaceId;
	session?: SessionId;
	onStarted?: (session: SessionId) => void;
	toolbar?: ReactNode;
	game?: Game;
	back: () => void;
};
type Draw = (panel: Panel) => ReactNode;
function recentList(key: string): Recent[] {
	try {
		const data: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
		if (Array.isArray(data))
			return data
				.filter(
					(r) =>
						typeof r?.id === "string" &&
						typeof r.scene === "string" &&
						(!r.session || typeof r.session === "string"),
				)
				.slice(0, 20);
	} catch {}
	return [];
}
// Compare against Library.scan's canonical folder. Unicode case folding is
// not a filesystem identity test: k and K can be distinct NTFS directories.
// Refuse a noncanonical component spelling rather than guess a destination.
export function comparable(path: string) {
	const normalized = path.replace(/\/+$/, "");
	if (!/^[A-Za-z]:[\\/]/.test(path)) return normalized;
	return path.charAt(0).toUpperCase() + path.slice(1).replaceAll("\\", "/").replace(/\/+$/, "");
}
// A Pi project's fixed defaults are authoritative, not a name or localStorage.
// Only the user's visible projects on this machine are candidates.
function ProjectPlace({ id, report }: { id: WorkspaceId; report: LocationReport }) {
	const state = useNearestDefaults(id);
	const choice = state.kind === "ready" && state.home === id ? state.defaults?.location : undefined;
	const location = choice?.kind === "folder" ? choice.location : null;
	const ready = state.kind !== "loading";
	const machine = location?.machine,
		folder = location?.folder;
	useEffect(() => {
		if (ready) report(id, state.kind === "failed" ? "failed" : machine && folder ? { machine, folder } : null);
	}, [id, ready, machine, folder, report, state.kind]);
	return null;
}
function Loading({ children }: { children: string }) {
	return (
		<Stack direction="row" align="center" gap="small" role="status" className={s.status}>
			<WorkingMark working />
			{children}
		</Stack>
	);
}
const NEW_SESSION = "Yeni oturum";
function sessionOptions(rows: readonly { workspace: WorkspaceId; name: string }[]) {
	// Match the whitespace that browsers display in an option or preview.
	const shown = rows.map((row) => ({ ...row, name: row.name.trim().replace(/\s+/gu, " ") || "Oturum" }));
	const groups = Map.groupBy(shown, (row) => row.name);
	const labels = new Map<WorkspaceId, string>();
	for (const [name, group] of groups) {
		if (group.length === 1 && name !== NEW_SESSION) continue;
		// Number by stable key, not display order. Never expose keys or shadow a real name.
		let n = 0;
		for (const id of group.map((row) => row.workspace).sort()) {
			let label: string;
			do label = `#${++n} · ${name}`;
			while (groups.has(label));
			labels.set(id, label);
		}
	}
	return shown.map(({ workspace, name }) => ({ workspace, label: labels.get(workspace) ?? name }));
}
function Editor({
	project,
	draw,
	save,
	refresh,
	open,
	back,
}: {
	project: Edition;
	draw: Draw;
	save: (row: Recent) => void;
	refresh: () => Promise<void>;
	open: Game["open"];
	back: () => void;
}) {
	const { info, id, scene } = project;
	const sessions = useRolePlaces(id, ALL);
	const location = useWorkspace(id, READ);
	const target = location.kind === "ready" ? location.held : undefined;
	const create = useAction(target);
	const [creating, lock] = useState(false);
	const [chosen, select] = useState<SessionId | null | undefined>(undefined);
	const list = sessionOptions(
		sessions.kind === "ready"
			? sessions.rows.filter((r) => r.kind === SessionWorkspace.name && r.path.at(-2)?.workspace === id)
			: [],
	);
	const want = chosen === undefined ? project.last : chosen;
	const active = list.find((r) => sessionOf(r.workspace) === want);
	const session = active ? sessionOf(active.workspace) : undefined;
	useEffect(() => {
		if (sessions.kind === "ready" && (!want || session || chosen === undefined)) save({ id, scene, session });
	}, [sessions.kind, id, scene, session, save, want, chosen]);
	if (sessions.kind === "loading")
		return (
			<div className={shell.splash}>
				<Loading>Proje oturumları açılıyor…</Loading>
			</div>
		);
	const destination = active?.label ?? NEW_SESSION;
	const toolbar = (
		<>
			<Stack className={s.sessions} direction="row" align="center" gap="small">
				<select
					className={shell.select}
					aria-label="Proje oturumu"
					title={destination}
					disabled={creating}
					value={session ?? ""}
					onChange={(event) => {
						const match = list.find((r) => r.workspace === event.target.value);
						select(match ? sessionOf(match.workspace) : null);
					}}
				>
					<option value="">{NEW_SESSION}</option>
					{list.map((row) => (
						<option key={row.workspace} value={row.workspace}>
							{row.label}
						</option>
					))}
				</select>
				<IconButton
					hierarchy="tertiary"
					density="compact"
					aria-label={NEW_SESSION}
					disabled={creating}
					title={NEW_SESSION}
					onClick={() => select(null)}
				>
					<AddIcon />
				</IconButton>
			</Stack>
			{sessions.kind !== "ready" && <ErrorLine text="Proje oturumları okunamadı." />}
		</>
	);
	return draw({
		place: id,
		session,
		onStarted: select,
		back,
		toolbar,
		game: {
			title: info.name,
			destination,
			createBound: session
				? undefined
				: async () => {
						const api = target?.can.make;
						if (!api || creating) return;
						lock(true);
						try {
							const made = await create.overlap((ctx) =>
								api.makeWorkspace(
									{
										kind: SessionWorkspace.name,
										name: `${info.name} · Studio`,
										input: {
											location: {
												kind: "folder",
												location: { machine: project.machine, folder: info.folder },
											},
										},
									},
									ctx,
								),
							);
							if (made.kind !== "done") return;
							const next = sessionOf(made.value.workspace);
							select(next);
							return next;
						} finally {
							lock(false);
						}
					},
			folder: info.folder,
			machine: project.machine,
			scene,
			scenes: info.scenes,
			refresh,
			choose: (next) => save({ id, scene: next, session }),
			open,
		},
	});
}
function ProjectLink({
	ready,
	error,
	matches,
	match,
	onChange,
}: {
	ready: boolean;
	error?: string;
	matches: Found[];
	match?: Found;
	onChange: (id?: WorkspaceId) => void;
}) {
	if (!ready) return error ? <ErrorLine text={error} /> : <Loading>Pi proje klasörleri kontrol ediliyor…</Loading>;
	if (matches.length > 1)
		return (
			<Field.Root>
				<Field.Label htmlFor="godot-project">Pi projesi</Field.Label>
				<select
					className={shell.select}
					id="godot-project"
					aria-label="Pi projesi"
					value={match?.id ?? ""}
					onChange={(e) => onChange(matches.find((p) => p.id === e.target.value)?.id)}
				>
					<option value="">Pi projesini seç</option>
					{matches.map((p) => (
						<option key={p.id} value={p.id}>
							{p.name} · {p.id.slice(-5)}
						</option>
					))}
				</select>
			</Field.Root>
		);
	if (match) return <RowNote Icon={ChatBubbleIcon}>Pi oturumları: {match.name}</RowNote>;
	if (error) return <ErrorLine text={error} />;
	return <RowNote Icon={LockIcon}>Bu klasöre bağlı özel bir Pi projesi oluşturulacak.</RowNote>;
}
export function Projects({
	root,
	person,
	preferred,
	requested,
	draw,
	demo,
}: {
	root: WorkspaceId;
	person: string;
	preferred?: WorkspaceId;
	requested?: SessionId;
	draw: Draw;
	demo: (back: () => void) => ReactNode;
}) {
	const lib = useHeld(Library, {}, READ);
	const held = lib.kind === "ready" ? lib.held : undefined;
	const action = useAction(held);
	const place = useWorkspace(root, READ);
	const target = place.kind === "ready" ? place.held : undefined;
	const make = useAction(target);
	const projects = useRolePlaces(root, CONTAINERS);
	const devices = useThings(root, DEVICES);
	const device = devices.kind === "ready" ? devices.rows[0]?.thing : undefined;
	const key = `godot.recent.v1.${person}.${root}`;
	const [recent, setRecent] = useState(() => recentList(key));
	const [locations, locate] = useState<Record<string, Location | null | "failed">>({});
	const report = useCallback<LocationReport>((id, location) => locate((old) => ({ ...old, [id]: location })), []);
	const [active, setActive] = useState<Edition>();
	const [sample, setSample] = useState(Boolean(requested && !preferred));
	const [name, rename] = useState("");
	const [kind, setKind] = useState("2d");
	const [path, setPath] = useState("");
	const [picking, pick] = useState<Location | null>(null);
	const [creating, create] = useState(false);
	const [error, fail] = useState("");
	const [busy, lock] = useState(false);
	const inFlight = useRef(false);
	const [info, setInfo] = useState<ProjectInfo>();
	const [scene, select] = useState("");
	const [trusted, trust] = useState(false);
	const [selectedId, prefer] = useState<WorkspaceId>();
	const folderInput = useRef<HTMLInputElement>(null);
	const sceneSelect = useRef<HTMLSelectElement>(null);
	const reviewing = useRef<ProjectInfo | undefined>(undefined);
	// Move with the step, not on first render or when the Pi project list updates.
	useEffect(() => {
		if (busy || reviewing.current === info) return;
		reviewing.current = info;
		(info ? sceneSelect : folderInput).current?.focus();
	}, [busy, info]);
	const rows = projects.kind === "ready" ? projects.rows.filter((r) => r.kind === Project.name) : [];
	const ready =
		projects.kind === "ready" && device !== undefined && rows.every((r) => Object.hasOwn(locations, r.workspace));
	const known: Found[] = rows.flatMap((r) => {
		const loc = locations[r.workspace];
		return loc && loc !== "failed" && String(loc.machine) === String(device)
			? [{ id: r.workspace, name: r.name, folder: loc.folder }]
			: [];
	});
	const incomplete = rows.some((r) => locations[r.workspace] === "failed");
	const matches = info ? known.filter((p) => comparable(p.folder) === comparable(info.folder)) : [];
	const match =
		matches.find((p) => p.id === selectedId) ??
		matches.find((p) => p.id === preferred) ??
		(matches.length === 1 ? matches[0] : undefined);
	const remember = useCallback(
		(row: Recent) => {
			const next = [row, ...recentList(key).filter((item) => item.id !== row.id)].slice(0, 20);
			try {
				localStorage.setItem(key, JSON.stringify(next));
			} catch {}
			setRecent(next);
			setActive((old) =>
				old && old.id === row.id && old.scene !== row.scene ? { ...old, scene: row.scene, last: row.session } : old,
			);
		},
		[key],
	);
	function clear() {
		setInfo(undefined);
		trust(false);
		fail("");
		prefer(undefined);
	}
	function back() {
		clear();
		setActive(undefined);
		setSample(false);
	}
	function guard(task: () => Promise<void>) {
		if (busy || inFlight.current) return;
		inFlight.current = true;
		lock(true);
		fail("");
		void task()
			.catch((e: unknown) => fail(e instanceof Error ? e.message : "İşlem yapılamadı."))
			.finally(() => {
				inFlight.current = false;
				lock(false);
			});
	}
	const disabled = busy || !held || !path.trim() || (creating && !name.trim());
	function submit() {
		if (!disabled) inspect(path, creating);
	}
	function onEnter(e: KeyboardEvent<HTMLInputElement>) {
		if (e.key !== "Enter" || e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
		e.preventDefault();
		if (!e.repeat) submit();
	}
	function inspect(folder: string, newGame: boolean, which?: WorkspaceId) {
		guard(async () => {
			clear();
			prefer(which);
			if (!held) throw Error("Pi proje erişimi yok.");
			const response = await action.overlap((ctx) =>
				newGame ? held.plain.create({ parent: folder, name, kind }, ctx) : held.plain.scan({ folder }, ctx),
			);
			if (response.kind !== "done") throw Error("Proje okunamadı. Pi bağlantısını kontrol et.");
			const value = response.value;
			const project = value.project;
			if (!project) throw Error(value.error ?? "Açılabilir sahne yok.");
			setInfo(project);
			setPath(project.folder);
			pick(null);
			create(false);
			const old = recent.find(
				(item) =>
					item.id === which ||
					(!which && known.some((p) => p.id === item.id && comparable(p.folder) === comparable(project.folder))),
			);
			select(old && project.scenes.includes(old.scene) ? old.scene : project.main);
			if (old && !which) prefer(old.id);
		});
	}
	function enter() {
		if (!info || !ready || !trusted || !scene || !held) return;
		guard(async () => {
			const workspace = match?.id;
			if (!workspace && incomplete) throw Error("Pi proje listesi eksik. Yenileyip tekrar dene.");
			if (!workspace && matches.length) throw Error("Bir Pi projesi seç.");
			let id = workspace;
			if (!id) {
				const api = target?.can.make;
				if (!api) throw Error("Bu konumda Pi projesi oluşturulamıyor.");
				const result = await make.overlap((ctx) =>
					api.makeWorkspace(
						{ kind: Project.name, name: info.name, input: { folder: info.folder, private: true } },
						ctx,
					),
				);
				if (result.kind !== "done") throw Error("Özel Pi projesi oluşturulamadı.");
				id = result.value.workspace;
			}
			const last = preferred === id && requested ? requested : recent.find((item) => item.id === id)?.session;
			setActive({ machine: String(device), info, id, scene, last });
		});
	}
	async function open() {
		if (!held || !active) throw Error("Proje kapalı.");
		const response = await action.overlap((ctx) =>
			held.plain.open({ folder: active.info.folder, scene: active.scene }, ctx),
		);
		if (response.kind !== "done") throw Error("Proje hazırlanamadı.");
		if (!response.value.frame) throw Error(response.value.error ?? "Sahne yüklenemedi.");
		return response.value.frame;
	}
	async function refresh() {
		if (!held || !active) return;
		const id = active.id;
		const res = await action.overlap((ctx) => held.plain.scan({ folder: active.info.folder }, ctx));
		if (res.kind !== "done") return;
		const next = res.value.project;
		if (!next || next.folder !== active.info.folder) return;
		setActive((old) => (old?.id === id ? { ...old, info: next } : old));
	}
	if (sample) return demo(back);
	if (active)
		return (
			<Editor
				key={active.id}
				project={active}
				draw={draw}
				save={remember}
				refresh={refresh}
				open={open}
				back={back}
			/>
		);
	const order = [...(preferred ? [preferred] : []), ...recent.map((item) => item.id)];
	const cards = Array.from(new Set(order)).flatMap((id) => known.filter((p) => p.id === id));
	const actionError =
		lib.kind !== "ready" && lib.kind !== "loading"
			? "Yerel proje erişimi için Pi sahibi olarak giriş yap."
			: error || undefined;
	const listError =
		(projects.kind !== "ready" && projects.kind !== "loading") || (devices.kind !== "loading" && !device)
			? "Pi proje listesi okunamadı. Sayfayı yenileyip tekrar dene."
			: incomplete
				? "Bazı Pi projeleri doğrulanamadı. Sayfayı yenileyip tekrar dene."
				: undefined;
	const recentRows = cards.map((p) => {
		const lastScene = recent.find((r) => r.id === p.id)?.scene;
		return (
			<ChoiceRow
				key={p.id}
				data={{ "data-project": p.id }}
				Icon={FolderIcon}
				name={<b className={s.name}>{p.name}</b>}
				description={
					<code dir="ltr" className={s.path}>
						{p.folder}
					</code>
				}
				end={
					<span className={s.scene} title={lastScene}>
						{lastScene}
					</span>
				}
				disabled={busy}
				onChoose={() => inspect(p.folder, false, p.id)}
			/>
		);
	});
	const form = info ? (
		<>
			<Stack align="stretch" gap="xSmall">
				<TitleRow
					level={2}
					name={info.name}
					actions={
						<Button density="compact" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={clear}>
							Geri
						</Button>
					}
				/>
				<code className={s.path} dir="ltr" data-selectable="">
					{info.folder}
				</code>
			</Stack>
			<Field.Root>
				<Field.Label htmlFor="godot-scene">Açılış sahnesi</Field.Label>
				<select
					ref={sceneSelect}
					className={shell.select}
					id="godot-scene"
					value={scene}
					title={scene}
					onChange={(e) => select(e.target.value)}
				>
					{info.scenes.map((f) => (
						<option key={f}>{f}</option>
					))}
				</select>
			</Field.Root>
			<ProjectLink ready={ready} error={listError} matches={matches} match={match} onChange={prefer} />
			<Stack gap="xSmall">
				<SelectionControlAndLabel
					control={
						<Checkbox.Root checked={trusted} aria-describedby="godot-trust-note" onCheckedChange={trust}>
							<Checkbox.Indicator />
						</Checkbox.Root>
					}
				>
					Bu projeye güveniyorum. Kodun önizlemede çalışmasına izin veriyorum.
				</SelectionControlAndLabel>
				<div id="godot-trust-note" className={s.status}>
					Sahne duraklatılmış açılır. Başlangıç kodu çalışabilir. Inspector değişiklikleri dosyalara yazılmaz.
				</div>
			</Stack>
			<Button
				hierarchy="primary"
				iconStart={<FolderOpenIcon />}
				className={s.submit}
				data-open=""
				pending={busy}
				disabled={!trusted || busy || !ready || (!match && (incomplete || matches.length > 1))}
				onClick={enter}
			>
				Studio’da aç
			</Button>
		</>
	) : (
		<>
			<SegmentedControl.Root
				aria-label="Proje işlemi"
				density="compact"
				value={[creating ? "create" : "open"]}
				disabled={busy}
				onValueChange={([next]) => {
					if (!next) return;
					clear();
					create(next === "create");
				}}
			>
				<SegmentedControl.Item value="open">Proje aç</SegmentedControl.Item>
				<SegmentedControl.Item value="create">Yeni oyun</SegmentedControl.Item>
			</SegmentedControl.Root>
			{creating && (
				<>
					<Field.Root>
						<Field.Label>Oyun adı</Field.Label>
						<Input
							id="game-name"
							value={name}
							maxLength={64}
							placeholder="Örn. Kuzey Adası"
							onValueChange={(value) => {
								fail("");
								rename(value);
							}}
							onKeyDown={onEnter}
						/>
					</Field.Root>
					<Fieldset.Root>
						<Fieldset.Legend>Oyun şablonu</Fieldset.Legend>
						<SegmentedControl.Root
							className={s.templates}
							aria-label="Oyun şablonu"
							density="compact"
							value={[kind]}
							onValueChange={([next]) => {
								if (next) setKind(next);
							}}
						>
							<SegmentedControl.Item value="2d">2D · Körfez</SegmentedControl.Item>
							<SegmentedControl.Item value="3d">3D · Plato</SegmentedControl.Item>
							<SegmentedControl.Item value="b2">Boş 2D</SegmentedControl.Item>
							<SegmentedControl.Item value="b3">Boş 3D</SegmentedControl.Item>
						</SegmentedControl.Root>
					</Fieldset.Root>
				</>
			)}
			<Field.Root>
				<Field.Label>{creating ? "Üst klasör" : "Proje klasörü"}</Field.Label>
				<Stack direction="row" align="center" gap="small">
					<Input
						ref={folderInput}
						className={s.folder}
						id="game-folder"
						placeholder={creating ? "Mevcut klasörün tam yolu" : "Klasör veya project.godot yolu"}
						value={path}
						onValueChange={(value) => {
							fail("");
							setPath(value);
							pick(null);
						}}
						onKeyDown={onEnter}
					/>
					<LocationPicker
						workspace={root}
						value={picking}
						look="icon"
						onChange={(location) => {
							if (String(device) !== String(location.machine)) {
								fail("Yalnız bu cihazdaki klasörler destekleniyor.");
								return;
							}
							fail("");
							pick(location);
							setPath(location.folder);
						}}
					/>
				</Stack>
				<Field.Description>
					{creating
						? "Seçtiğin konumda oyun adıyla yeni bir klasör açılır. Mevcut dosyalara yazılmaz."
						: "Bu cihazdaki küçük, metin tabanlı Godot 4 projeleri. Haricî varlık, eklenti veya C# gerektirmeyen sahneler."}
				</Field.Description>
			</Field.Root>
			<Button
				hierarchy="primary"
				iconStart={creating ? <AddIcon /> : <SearchIcon />}
				className={s.submit}
				data-scan=""
				pending={busy}
				disabled={disabled}
				onClick={submit}
			>
				{busy ? "Hazırlanıyor…" : creating ? "Proje dosyalarını oluştur" : "Sahneleri bul"}
			</Button>
		</>
	);
	return (
		<div className={shell.studio}>
			{rows.map((r) => (
				<ProjectPlace key={r.workspace} id={r.workspace} report={report} />
			))}
			<div className={s.library}>
				<Stack data-testid="project-library" className={s.content} align="stretch" gap="large">
					<TitleRow
						level={1}
						mark={<LayersIcon />}
						name="Godot Studio"
						line={<span className={s.subtitle}>Godot 4 · 2D ve 3D</span>}
					/>
					<div className={s.layout}>
						<Stack className={s.form} align="stretch" gap="medium">
							{form}
							{lib.kind === "loading" ? (
								<Loading>Yerel proje erişimi bekleniyor…</Loading>
							) : (
								<ErrorLine text={actionError} />
							)}
						</Stack>
						<Stack align="stretch" gap="medium">
							<TitleRow level={2} mark={<HistoryIcon />} name="Son projeler" />
							{!info && listError && <ErrorLine text={listError} />}
							{!listError &&
								!cards.length &&
								(ready ? (
									<RowNote>Açtığın projeler ve son sahnelerin burada görünür.</RowNote>
								) : (
									<Loading>Projeler aranıyor…</Loading>
								))}
							{cards.length > 0 && <RowList>{recentRows}</RowList>}
							<RowList>
								<ChoiceRow
									data={{ "data-demo": "" }}
									Icon={ShapesIcon}
									name={<b className={s.name}>Relay Point</b>}
									description="Örnek sahneyi aç"
									end={
										<>
											3D · DEMO <ChevronRightIcon />
										</>
									}
									disabled={busy}
									onChoose={() => setSample(true)}
								/>
							</RowList>
						</Stack>
					</div>
				</Stack>
			</div>
		</div>
	);
}
