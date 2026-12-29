import {
	defineFacet,
	PI_WORKSPACE,
	type SessionId,
	sessionOf,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type AppProps,
	appView,
	homePath,
	LayersIcon,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame, StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { type HomeTileProps, homePart } from "@earendil-works/pi-roam/v1/web/home";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReactNode } from "react";
import { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { frameLabels as messages } from "./frame-access.ts";
import { FramePanel } from "./frame-view.tsx";
import { studioLanguage } from "./language.ts";
import { StageLaunch } from "./launch.ts";
import { StudioLocale, useLanguage } from "./locale.tsx";
import { StudioApp, studioPlugin } from "./plugin.ts";
import { comparable, Projects } from "./project-view.tsx";
import { type Game, Studio } from "./studio.tsx";

export default defineFacet((_host, self) => {
	appView(self, { id: StudioApp, title: messages.message("title"), icon: LayersIcon, component: StudioView });
	homePart(self, { slot: "tile", part: studioPlugin.id("tile"), component: Tile });
	composerPart(self, { slot: "controls", part: studioPlugin.id("draft"), component: Draft });
	self.contribute(Translations, messages.translations);
});
function Tile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const title = t("title");
	useLayoutEffect(() => {
		onTile({
			title,
			glyph: {
				columns: 6,
				cells: [
					[0, 1, "blue"],
					[0, 4, "blue"],
					[1, 0, "cyan"],
					[1, 2, "blue"],
					[1, 3, "blue"],
					[1, 5, "cyan"],
					[2, 0, "blue"],
					[2, 5, "blue"],
					[3, 1, "blue"],
					[3, 2, "coral"],
					[3, 3, "coral"],
					[3, 4, "blue"],
					[4, 2, "cyan"],
					[4, 3, "cyan"],
				],
			},
			path: homePath([], StudioApp),
		});
		return () => onTile(null);
	}, [onTile, title]);
	return null;
}
type Register = (composer: ComposerButtonProps, location?: Location | null) => () => void;
const Bridge = createContext<Register | null>(null);
function Draft(props: ComposerButtonProps) {
	const register = useContext(Bridge);
	const session = props.where.session;
	useLayoutEffect(() => (!session ? register?.(props) : undefined), [register, props, session]);
	return register && session ? <DraftAt composer={props} session={session} register={register} /> : null;
}
// Session membership alone doesn't tell us where the active conversation works.
function DraftAt({
	composer,
	session,
	register,
}: {
	composer: ComposerButtonProps;
	session: SessionId;
	register: Register;
}) {
	const state = useConversationLocation(session, composer.where.conversation);
	const resolved = state.kind === "ready" ? state.chosen : null;
	useLayoutEffect(() => register(composer, resolved), [composer, resolved, register]);
	return null;
}
const NO_READ = [] as const;
function StudioView(props: AppProps) {
	const { locale } = useMessages(messages);
	const language = studioLanguage(locale, navigator.languages);
	return (
		<StudioLocale value={language}>
			<WorkspaceView {...props} />
		</StudioLocale>
	);
}

function WorkspaceView({ path, root }: AppProps) {
	const lang = useLanguage();
	const last = path.at(-1);
	const session = last?.kind === SessionWorkspace.name ? sessionOf(last.workspace) : undefined;
	const who = useMe();
	const pi = useWorkspace(PI_WORKSPACE, ["info"] as const);
	const place = last?.workspace ?? root ?? (pi.kind === "ready" ? pi.held.data.info.workspace : undefined);
	const launch = useHeld(StageLaunch, {}, NO_READ);
	const held = launch.kind === "ready" ? launch.held : undefined;
	const action = useAction(held);
	async function startFrame() {
		if (!held) throw new Error("Oturum bulunamadı.");
		const answer = await action.overlap((ctx) => held.plain.start({}, ctx));
		if (answer.kind !== "done") throw new Error("Sahneye erişilemedi.");
		return answer.value.url;
	}
	if (launch.kind !== "ready" && launch.kind !== "loading")
		return (
			<div lang={lang} dir="ltr">
				Godot Studio ·{" "}
				{lang === "tr"
					? "Sahneyi açmak için Pi oturumunu kontrol edin."
					: "Check your Pi session to open the scene."}
			</div>
		);
	if (!place || !held)
		return (
			<div lang={lang} dir="ltr">
				Godot Studio · {lang === "tr" ? "Çalışma alanı bekleniyor…" : "Waiting for workspace…"}
			</div>
		);

	if (pi.kind !== "ready" || !who)
		return (
			<div lang={lang} dir="ltr">
				Godot Studio · {lang === "tr" ? "Pi bekleniyor…" : "Waiting for Pi…"}
			</div>
		);
	const preferred = path.findLast((row) => row.kind === Project.name)?.workspace;
	if (who.kind !== "person" || !who.owner) return <AgentStudio place={place} session={session} start={startFrame} />;
	return (
		<Projects
			key={`${who.person}:${pi.held.data.info.workspace}:${last?.workspace ?? ""}`}
			root={pi.held.data.info.workspace}
			person={who.person}
			preferred={preferred}
			requested={session}
			draw={(props) => <AgentStudio key={props.place} {...props} start={startFrame} />}
			demo={(back) => <AgentStudio place={place} session={session} start={startFrame} back={back} />}
		/>
	);
}

function AgentStudio({
	place,
	session,
	start,
	game,
	back,
	toolbar,
	onStarted,
}: {
	place: WorkspaceId;
	session?: SessionId;
	start: () => Promise<string>;
	game?: Game;
	back?: () => void;
	toolbar?: ReactNode;
	onStarted?: (session: SessionId) => void;
}) {
	const active = useRef<ComposerButtonProps | null>(null);
	const location = useRef<Location | null>(null);
	const [readySession, registered] = useState<SessionId>();
	const [register] = useState<Register>(() => (props: ComposerButtonProps, chosen?: Location | null) => {
		location.current = chosen ?? null;
		active.current = props;
		if (chosen && props.where.session) registered(props.where.session);
		return () => {
			if (active.current === props) active.current = null;
		};
	});
	function insert(text: string) {
		const composer = active.current;
		if (!composer || composer.where.session !== session || (!session && composer.where.workspace !== place))
			return false;
		if (
			game &&
			(!session ||
				!location.current ||
				location.current.machine !== game.machine ||
				comparable(location.current.folder) !== comparable(game.folder))
		)
			return false;
		composer.insert(`${text}\n`);
		composer.focus();
		return true;
	}
	return (
		<Studio
			sessionKey={session ?? place}
			toolbar={toolbar}
			game={game}
			onBack={back}
			frameUrl={start}
			onQuote={insert}
			framePanel={
				game && session
					? (run, body, reload) => (
							<FramePanel
								key={`frame:${session}`}
								ready={readySession === session}
								run={run}
								reload={reload}
								session={session}
								game={game}
								body={body}
								insert={insert}
							/>
						)
					: undefined
			}
			agent={
				<Bridge.Provider key={session ?? place} value={register}>
					{session ? (
						<SessionFrame key={session} session={session} />
					) : (
						<StartComposer place={place} onStarted={onStarted} />
					)}
				</Bridge.Provider>
			}
		/>
	);
}
