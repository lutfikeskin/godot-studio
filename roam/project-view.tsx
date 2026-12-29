import {
	Button,
	Checkbox,
	Field,
	Fieldset,
	IconButton,
	Input,
	Popover,
	SegmentedControl,
	SelectionControlAndLabel,
	Separator,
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
	usePopup,
	useRolePlaces,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { localizeIssue } from "./issues.ts";
import s from "./library.module.css";
import { libraryCopy } from "./library-copy.ts";
import { useLanguage } from "./locale.tsx";
import type { PngActions } from "./png-api.ts";
import { Library, type ProjectInfo } from "./projects.ts";
import { BeforeSwitch } from "./review-flow.tsx";
import shell from "./studio.module.css";
import type { Game } from "./studio.tsx";
import { VersionPanel } from "./version-panel.tsx";
import type { VersionActions } from "./versions.ts";

const CONTAINERS = { containers: true } as const;
const ALL = {};
const DEVICES = { kind: ThisDevice } as const;
const READ = [] as const;
type LibraryError = keyof typeof libraryCopy.tr.errors | { issue: string };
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
function sessionOptions(rows: readonly { workspace: WorkspaceId; name: string }[], t: typeof libraryCopy.tr) {
	// Match browser whitespace for collisions only. Keep the original session name in the label.
	const shown = rows.map(({ workspace, name }) => ({ workspace, name: name.trim() ? name : t.session }));
	const groups = Map.groupBy(shown, (row) => row.name.trim().replace(/\s+/gu, " "));
	const prefixes = new Map<WorkspaceId, string>();
	for (const [name, group] of groups) {
		if (group.length === 1 && name !== t.newSession) continue;
		// Number by stable key, not display order. Never expose keys or shadow a real name.
		let n = 0;
		for (const id of group.map((row) => row.workspace).sort()) {
			let prefix: string;
			do prefix = `#${++n} · `;
			while (groups.has(prefix + name));
			prefixes.set(id, prefix);
		}
	}
	return shown.map(({ workspace, name }) => ({ workspace, label: (prefixes.get(workspace) ?? "") + name }));
}
function Editor({
	native,
	versions,
	project,
	draw,
	save,
	refresh,
	png,
	open,
	back,
}: {
	project: Edition;
	draw: Draw;
	save: (row: Recent) => void;
	refresh: () => Promise<void>;
	open: Game["open"];
	png: PngActions;
	native: Game["native"];
	versions: VersionActions;
	back: () => void;
}) {
	const lang = useLanguage();
	const t = libraryCopy[lang];
	const { info, id, scene } = project;
	const sessions = useRolePlaces(id, ALL);
	const location = useWorkspace(id, READ);
	const target = location.kind === "ready" ? location.held : undefined;
	const create = useAction(target);
	const [creating, lock] = useState(false);
	const popup = usePopup();
	const [chosen, select] = useState<SessionId | null | undefined>(undefined);
	const list = sessionOptions(
		sessions.kind === "ready"
			? sessions.rows.filter((r) => r.kind === SessionWorkspace.name && r.path.at(-2)?.workspace === id)
			: [],
		t,
	);
	const want = chosen === undefined ? project.last : chosen;
	const active = list.find((r) => sessionOf(r.workspace) === want);
	const session = active ? sessionOf(active.workspace) : undefined;
	useEffect(() => {
		if (sessions.kind === "ready" && (!want || session || chosen === undefined)) save({ id, scene, session });
	}, [sessions.kind, id, scene, session, save, want, chosen]);
	if (sessions.kind === "loading")
		return (
			<div className={shell.splash} lang={lang} dir="ltr">
				<Loading>{t.openingSessions}</Loading>
			</div>
		);
	const destination = active?.label ?? t.newSession;
	const toolbar = (
		<BeforeSwitch.Consumer>
			{(request) => (
				<Popover.Root {...popup}>
					<Popover.Trigger
						render={
							<IconButton
								data-testid="session-switch"
								title={t.piSessions(info.name)}
								aria-label={t.piSessions(info.name)}
								hierarchy="tertiary"
							/>
						}
					>
						<ChatBubbleIcon />
					</Popover.Trigger>
					<Popover.Portal keepMounted>
						<Popover.Positioner side="bottom" align="end" sideOffset={4}>
							<Popover.Popup aria-label={t.piSessions(info.name)}>
								<Popover.Title>{t.projectSession}</Popover.Title>
								<Stack className={s.sessions} direction="row" align="center" gap="small">
									<select
										className={shell.select}
										aria-label={t.projectSession}
										title={destination}
										disabled={creating}
										value={session ?? ""}
										onChange={(event) => {
											const match = list.find((r) => r.workspace === event.target.value);
											popup.onOpenChange(false);
											request(() => select(match ? sessionOf(match.workspace) : null));
										}}
									>
										<option value="">{t.newSession}</option>
										{list.map((row) => (
											<option key={row.workspace} value={row.workspace}>
												{row.label}
											</option>
										))}
									</select>
									<IconButton
										hierarchy="tertiary"
										density="compact"
										aria-label={t.newSession}
										disabled={creating}
										title={t.newSession}
										onClick={() => {
											popup.onOpenChange(false);
											request(() => select(null));
										}}
									>
										<AddIcon />
									</IconButton>
								</Stack>
								{sessions.kind !== "ready" && <ErrorLine text={t.sessionsUnavailable} />}
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			)}
		</BeforeSwitch.Consumer>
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
			png,
			native,
			versions: (locked) => (
				<VersionPanel
					key={JSON.stringify([info.folder, scene])}
					api={versions}
					folder={info.folder}
					scene={scene}
					locked={locked}
				/>
			),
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
	const t = libraryCopy[useLanguage()];
	if (!ready) return error ? <ErrorLine text={error} /> : <Loading>{t.checkingFolders}</Loading>;
	if (matches.length > 1)
		return (
			<Field.Root>
				<Field.Label htmlFor="godot-project">{t.piProject}</Field.Label>
				<select
					className={shell.select}
					id="godot-project"
					aria-label={t.piProject}
					value={match?.id ?? ""}
					onChange={(e) => onChange(matches.find((p) => p.id === e.target.value)?.id)}
				>
					<option value="">{t.chooseProject}</option>
					{matches.map((p) => (
						<option key={p.id} value={p.id}>
							{p.name} · {p.id.slice(-5)}
						</option>
					))}
				</select>
			</Field.Root>
		);
	if (match) return <RowNote Icon={ChatBubbleIcon}>{t.piSessions(match.name)}</RowNote>;
	if (error) return <ErrorLine text={error} />;
	return <RowNote Icon={LockIcon}>{t.privateProject}</RowNote>;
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
	const lang = useLanguage();
	const t = libraryCopy[lang];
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
	const [error, fail] = useState<LibraryError>();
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
		fail(undefined);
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
		fail(undefined);
		void task()
			.catch((e: unknown) => fail(e instanceof Error ? { issue: e.message } : "operationFailed"))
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
			if (!held) return fail("noAccess");
			const response = await action.overlap((ctx) =>
				newGame ? held.plain.create({ parent: folder, name, kind }, ctx) : held.plain.scan({ folder }, ctx),
			);
			if (response.kind !== "done") return fail("readFailed");
			const { project, error } = response.value;
			if (!project) return fail(error === undefined ? "noScenes" : { issue: error });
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
			if (!workspace && incomplete) return fail("incomplete");
			if (!workspace && matches.length) return fail("chooseProject");
			let id = workspace;
			if (!id) {
				const api = target?.can.make;
				if (!api) return fail("cannotCreate");
				const result = await make.overlap((ctx) =>
					api.makeWorkspace(
						{ kind: Project.name, name: info.name, input: { folder: info.folder, private: true } },
						ctx,
					),
				);
				if (result.kind !== "done") return fail("createFailed");
				id = result.value.workspace;
			}
			const last = preferred === id && requested ? requested : recent.find((item) => item.id === id)?.session;
			setActive({ machine: String(device), info, id, scene, last });
		});
	}
	// Studio localizes these errors when it renders them, including after a language switch.
	async function open() {
		if (!held || !active) throw Error("Proje kapalı.");
		const response = await action.overlap((ctx) =>
			held.plain.open({ folder: active.info.folder, scene: active.scene }, ctx),
		);
		if (response.kind !== "done") throw Error("Proje hazırlanamadı.");
		if (!response.value.frame) throw Error(response.value.error ?? "Sahne yüklenemedi.");
		const { frame, project } = response.value;
		if (!project || project.folder !== active.info.folder || !project.scenes.includes(active.scene))
			throw Error("Proje hazırlanamadı.");
		// The frame effect invokes this only for its current request.
		return {
			...frame,
			accept: () =>
				setActive((old) => (old?.id === active.id && old.scene === active.scene ? { ...old, info: project } : old)),
		};
	}
	// Never use a session or agent reference to access owner versions.
	const versions: VersionActions = {
		async list() {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.listVersions({}, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async prepare(folder, scene) {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.prepareVersion({ folder, scene }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async save(ticket, label) {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.saveVersion({ ticket, label }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async discard(ticket) {
			if (held) await action.overlap((ctx) => held.plain.discardVersion({ ticket }, ctx));
		},
		async inspect(id) {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.inspectVersion({ id }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async download(id) {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.downloadVersion({ id }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async remove(id, digest) {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.removeVersion({ id, digest }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
	};
	// The caller can only request this project's active preview. It cannot
	// supply an executable, extra arguments, scripts, or approval from an agent.
	const native: NonNullable<Game["native"]> = {
		async check(run) {
			if (!held || !active) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.checkDisk({ folder: active.info.folder, run }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async review(run) {
			if (!held || !active) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.reviewDisk({ folder: active.info.folder, run }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async discard(ticket) {
			if (held) await action.overlap((ctx) => held.plain.discardDisk({ ticket }, ctx));
		},
		async launch(ticket) {
			if (!held || !active) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.launchEditor({ ticket }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async replacement(ticket) {
			if (!held || !active) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.reloadDisk({ ticket }, ctx));
			if (reply.kind !== "done") return { issue: "failed" };
			const { issue, frame, project } = reply.value;
			if (
				issue ||
				!frame ||
				!project ||
				active.info.folder !== project.folder ||
				!project.scenes.includes(active.scene)
			)
				return { issue: issue ?? "failed" };
			return {
				frame,
				accept: () =>
					setActive((old) =>
						old?.id === active.id && old.scene === active.scene ? { ...old, info: project } : old,
					),
			};
		},
	};
	const png: PngActions = {
		async preparePlacement(run, key, sha256, x, y, z) {
			if (!held || !active) return { issue: "access" };
			const request = {
				folder: active.info.folder,
				run,
				key,
				sha256,
				x: Math.round(x * 1000),
				y: Math.round(y * 1000),
				z: z === undefined ? undefined : Math.round(z * 1000),
			};
			const reply = await action.overlap((ctx) => held.plain.preparePlacement(request, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async prepare(run, key, data, x, y, z) {
			if (!held || !active) return { issue: "access" };
			const request = {
				folder: active.info.folder,
				run,
				key,
				data,
				x: Math.round(x * 1000),
				y: Math.round(y * 1000),
				z: z === undefined ? undefined : Math.round(z * 1000),
			};
			const reply = await action.overlap((ctx) => held.plain.prepareMedia(request, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async apply(ticket) {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.applyMedia({ ticket }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async undo(ticket) {
			if (!held) return { issue: "access" };
			const reply = await action.overlap((ctx) => held.plain.undoMedia({ ticket }, ctx));
			return reply.kind === "done" ? reply.value : { issue: "failed" };
		},
		async discard(ticket) {
			if (held) await action.overlap((ctx) => held.plain.discardMedia({ ticket }, ctx));
		},
	};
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
				png={png}
				native={native}
				versions={versions}
				back={back}
			/>
		);
	const order = [...(preferred ? [preferred] : []), ...recent.map((item) => item.id)];
	const cards = Array.from(new Set(order)).flatMap((id) => known.filter((p) => p.id === id));
	const errorText = typeof error === "string" ? t.errors[error] : error && localizeIssue(error.issue, lang);
	const actionError = lib.kind !== "ready" && lib.kind !== "loading" ? t.ownerOnly : errorText || undefined;
	const listError =
		(projects.kind !== "ready" && projects.kind !== "loading") || (devices.kind !== "loading" && !device)
			? t.listUnavailable
			: incomplete
				? t.listIncomplete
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
							{t.back}
						</Button>
					}
				/>
				<code className={s.path} dir="ltr" data-selectable="">
					{info.folder}
				</code>
			</Stack>
			<Field.Root>
				<Field.Label htmlFor="godot-scene">{t.launchScene}</Field.Label>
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
			<Separator />
			<Stack gap="small">
				<div id="godot-trust-note" className={s.status}>
					{t.trustNote}
				</div>
				<SelectionControlAndLabel
					control={
						<Checkbox.Root checked={trusted} aria-describedby="godot-trust-note" onCheckedChange={trust}>
							<Checkbox.Indicator />
						</Checkbox.Root>
					}
				>
					{t.trust}
				</SelectionControlAndLabel>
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
				{t.openInStudio}
			</Button>
		</>
	) : (
		<>
			<SegmentedControl.Root
				aria-label={t.projectAction}
				value={[creating ? "create" : "open"]}
				disabled={busy}
				onValueChange={([next]) => {
					if (!next) return;
					clear();
					create(next === "create");
				}}
			>
				<SegmentedControl.Item value="open">{t.openProject}</SegmentedControl.Item>
				<SegmentedControl.Item value="create">{t.newGame}</SegmentedControl.Item>
			</SegmentedControl.Root>
			{creating ? (
				<>
					<Field.Root>
						<Field.Label>{t.gameName}</Field.Label>
						<Input
							id="game-name"
							value={name}
							maxLength={64}
							placeholder={t.gameExample}
							onValueChange={(value) => {
								fail(undefined);
								rename(value);
							}}
							onKeyDown={onEnter}
						/>
						<Field.Description>{t.createHint}</Field.Description>
					</Field.Root>
					<Fieldset.Root>
						<Fieldset.Legend>{t.gameTemplate}</Fieldset.Legend>
						<SegmentedControl.Root
							className={s.templates}
							aria-label={t.gameTemplate}
							density="compact"
							value={[kind]}
							onValueChange={([next]) => {
								if (next) setKind(next);
							}}
						>
							<SegmentedControl.Item value="2d">{t.bay2d}</SegmentedControl.Item>
							<SegmentedControl.Item value="3d">{t.plateau3d}</SegmentedControl.Item>
							<SegmentedControl.Item value="b2">{t.blank2d}</SegmentedControl.Item>
							<SegmentedControl.Item value="b3">{t.blank3d}</SegmentedControl.Item>
						</SegmentedControl.Root>
					</Fieldset.Root>
				</>
			) : (
				<RowNote>{t.openHint}</RowNote>
			)}
			<Field.Root>
				<Field.Label>{creating ? t.parentFolder : t.projectFolder}</Field.Label>
				<Stack direction="row" align="center" gap="small">
					<Input
						ref={folderInput}
						className={s.folder}
						id="game-folder"
						placeholder={creating ? t.parentPath : t.projectPath}
						value={path}
						onValueChange={(value) => {
							fail(undefined);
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
								fail("localOnly");
								return;
							}
							fail(undefined);
							pick(location);
							setPath(location.folder);
						}}
					/>
				</Stack>
				<Field.Description>{t.folderHint}</Field.Description>
			</Field.Root>
			<Stack direction="row" wrap="wrap" align="center" gap="small">
				<Button
					hierarchy="primary"
					iconStart={creating ? <AddIcon /> : <SearchIcon />}
					className={s.submit}
					data-scan=""
					aria-describedby={creating ? undefined : "godot-scan-note"}
					pending={busy}
					disabled={disabled}
					onClick={submit}
				>
					{busy ? t.preparing : creating ? t.createFiles : t.findScenes}
				</Button>
				{!creating && (
					<span className={s.status} id="godot-scan-note">
						{t.scanHint}
					</span>
				)}
			</Stack>
		</>
	);
	const demoSection = !info && (
		<>
			<Separator />
			<Stack align="stretch" gap="small">
				<TitleRow
					level={2}
					mark={<ShapesIcon />}
					name="Relay Point"
					actions={
						<Button
							hierarchy="secondary"
							density="compact"
							data-demo=""
							aria-describedby="godot-demo-note"
							disabled={busy}
							onClick={() => setSample(true)}
						>
							{t.openSample}
						</Button>
					}
				/>
				<RowNote>
					<span id="godot-demo-note">{t.demoNote}</span>
				</RowNote>
			</Stack>
		</>
	);
	return (
		<div className={shell.studio} lang={lang} dir="ltr">
			{rows.map((r) => (
				<ProjectPlace key={r.workspace} id={r.workspace} report={report} />
			))}
			<div className={s.library}>
				<Stack data-testid="project-library" className={info ? s.review : s.content} align="stretch" gap="large">
					<TitleRow
						level={1}
						mark={<LayersIcon />}
						name={t.projects}
						actions={
							held && (
								<VersionPanel
									key={JSON.stringify([info?.folder, scene])}
									api={versions}
									folder={info?.folder}
									scene={info ? scene : undefined}
									locked={busy}
								/>
							)
						}
						line={<span className={s.subtitle}>Godot Studio</span>}
					/>
					<Separator />
					<div className={s.layout}>
						<Stack className={s.form} align="stretch" gap="large">
							<Stack align="stretch" gap="medium">
								{form}
								{lib.kind === "loading" ? (
									<Loading>{t.waitingForAccess}</Loading>
								) : (
									<ErrorLine text={actionError} />
								)}
							</Stack>
							{demoSection}
						</Stack>
						{!info && (
							<Stack align="stretch" gap="small">
								<TitleRow level={2} mark={<HistoryIcon />} name={t.recentProjects} />
								{listError && <ErrorLine text={listError} />}
								{!listError &&
									!cards.length &&
									(ready ? <RowNote>{t.noRecentProjects}</RowNote> : <Loading>{t.findingProjects}</Loading>)}
								{cards.length > 0 && <RowList>{recentRows}</RowList>}
							</Stack>
						)}
					</div>
				</Stack>
			</div>
		</div>
	);
}
