import { Button, Field, IconButton, Input, Stack } from "@earendil-works/elanor-react";
import { CloseIcon } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import a from "./asset-clarity.module.css";
import { localizeIssue } from "./issues.ts";
import { useLanguage } from "./locale.tsx";
import { validateObj } from "./obj.ts";
import { ObjPreview } from "./obj-preview.tsx";
import {
	type PlacementDraft,
	type PngActions,
	type PngProposal,
	type PngResponse,
	type PngTarget,
	stalePackage,
} from "./png-api.ts";
import { pngCopy } from "./png-copy.ts";
import s from "./png-import.module.css";
import studio from "./studio.module.css";
import { checkedWave, WavPreview } from "./wav-preview.tsx";

type Props = {
	api: PngActions;
	run?: string;
	target?: PngTarget;
	scene: string;
	folder: string;
	locked: boolean;
	reload: () => void;
	placement?: PlacementDraft;
	onPlacementReady?: (ready: boolean) => void;
};
type Notice = Pick<PngResponse, "issue" | "warning">;
type Write = Pick<PngProposal, "scene" | "key" | "kind" | "node" | "existing"> &
	Notice & {
		pending?: boolean;
		receipt?: string;
	};
const reserved = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;
const maxBytes = 131_072;

function suffix(name: string) {
	const ext = name.slice(-4).toLowerCase();
	if (ext === ".png" || ext === ".wav" || ext === ".obj") return ext;
}

function nodeKind(target: PngTarget, ext: ReturnType<typeof suffix>) {
	if (ext === ".obj") return target.kind === "Sprite3D" ? "MeshInstance3D" : undefined;
	if (ext === ".wav") return target.kind === "Sprite3D" ? "AudioStreamPlayer3D" : "AudioStreamPlayer2D";
	return target.kind;
}

// Only accept project-relative shelf keys. A drop is a position hint, not a
// file picker or a way to switch between 2D and 3D.
function validPlacement({ key, sha256, point }: PlacementDraft, target: PngTarget) {
	if (typeof key !== "string" || key.length > 230 || /\p{Default_Ignorable_Code_Point}/u.test(key)) return false;
	const blocked =
		/^[. ]|[. ]$|^(?:__studio|addons|node_modules|build|dist)$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
	if (!key.split("/").every((p) => p.length <= 180 && /^[\p{L}\p{M}\p{N}_. -]+$/u.test(p) && !blocked.test(p)))
		return false;
	const ext = suffix(key);
	if (!ext || !nodeKind(target, ext) || typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) return false;
	if (point === undefined) return true;
	const valid = (n?: number) => n !== undefined && Number.isFinite(n) && Math.abs(n) <= 1_000_000;
	return (
		!!point &&
		!Array.isArray(point) &&
		valid(point.x) &&
		(target.kind === "Sprite3D" ? point.y === 0 && valid(point.z) : valid(point.y) && point.z === undefined)
	);
}

function matchesTarget(edit: PngProposal, target: PngTarget, existing?: PlacementDraft) {
	const ext = suffix(edit.key);
	const kind = nodeKind(target, ext);
	if (!ext || !kind || edit.kind !== kind) return false;
	if (!existing) return (edit.existing === undefined || edit.existing === false) && edit.key === edit.node + ext;
	// An existing asset can be nested, have mixed case or already be used.
	// The server picks the new node name; the card's exact identity is fixed.
	return (
		edit.existing === true &&
		edit.key === existing.key &&
		edit.sha256 === existing.sha256 &&
		typeof edit.node === "string" &&
		!!edit.node.trim() &&
		typeof edit.before === "string" &&
		!!edit.before &&
		typeof edit.after === "string" &&
		!!edit.after &&
		edit.before !== edit.after
	);
}

function suggest(name: string) {
	const ext = suffix(name);
	const stem =
		name
			.split(/[\\/]/)
			.at(-1)!
			.slice(0, -4)
			.replace(/[^a-zA-Z0-9_]+/g, "_") || (ext === ".obj" ? "Mesh" : ext === ".wav" ? "Sound" : "Sprite");
	return (/^\d/.test(stem) || reserved.test(stem) ? `_${stem}` : stem).slice(0, 60);
}

function coordinate(text: string) {
	const raw = text.trim();
	if (!/^[+-]?(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(raw)) return;
	const n = Number(raw.replace(",", "."));
	if (Math.abs(n) <= 1_000_000) return n;
}

function preventRepeat(event: KeyboardEvent<HTMLElement>) {
	if (event.repeat && (event.key === "Enter" || event.key === " ") && !event.nativeEvent.isComposing) {
		event.preventDefault();
		event.stopPropagation();
	}
}

function Notices({
	issue,
	warning,
	undo,
	obj,
	existing,
}: Notice & { undo?: boolean; obj?: boolean; existing?: boolean }) {
	const lang = useLanguage();
	const t = pngCopy[lang];
	const issues = existing ? { ...t.issues, ...t.placement.issues } : t.issues;
	const code =
		undo && issue === "expired" ? "undoExpired" : !existing && obj && issue === "invalid" ? "invalidObj" : issue;
	return (
		<>
			{code && (
				<p role="alert" className={s.error} data-testid="png-error">
					{Object.hasOwn(issues, code) ? issues[code as keyof typeof issues] : issues.failed}
				</p>
			)}
			{warning && (
				<output className={s.warning} data-testid="png-warning" data-selectable="">
					{t.warning}: <bdi dir="ltr">{localizeIssue(warning, lang)}</bdi>
				</output>
			)}
		</>
	);
}

// Abandoned tickets also time out on the server if the owner disconnects.
function releaseTicket(api: PngActions, ticket: string) {
	void api.discard(ticket).catch(() => {});
}

function base64(bytes: Uint8Array) {
	let raw = "";
	for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(raw);
}

// Decode only the snapshot sent for this validated proposal, never the File's
// potentially misleading media type or a second read from a changing file.
async function checkedAsset(data: ArrayBuffer, proposal: PngProposal) {
	const { width, height, wave, sha256, bytes } = proposal;
	if (bytes !== data.byteLength || bytes < 1 || bytes > maxBytes || !/^[a-f0-9]{64}$/.test(sha256)) throw Error();
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	if (Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("") !== sha256) throw Error();
	if (proposal.key.endsWith(".obj")) {
		const expected = proposal.model;
		if (!expected || wave !== undefined || width !== undefined || height !== undefined) throw Error();
		const model = validateObj(new Uint8Array(data));
		const { vertices, triangles, size } = model.info;
		if (
			expected.vertices !== vertices ||
			expected.triangles !== triangles ||
			!Array.isArray(expected.size) ||
			expected.size.length !== 3 ||
			size.some((extent, i) => expected.size[i] !== extent)
		)
			throw Error();
		return { model };
	}
	if (proposal.model !== undefined) throw Error();
	if (proposal.key.endsWith(".wav")) {
		if (!wave || width !== undefined || height !== undefined) throw Error();
		return { wave: checkedWave(data, wave) };
	}
	const header = new DataView(data);
	if (
		wave !== undefined ||
		String.fromCharCode(...new Uint8Array(data, 0, 16)) !== "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" ||
		width === undefined ||
		height === undefined ||
		width < 1 ||
		width > 512 ||
		height < 1 ||
		height > 512 ||
		header.getUint32(16) !== width ||
		header.getUint32(20) !== height
	)
		throw Error();
	return { image: new Blob([data], { type: "image/png" }) };
}

type ReviewData = { proposal: PngProposal; asset?: Awaited<ReturnType<typeof checkedAsset>>; position: string };

function ProjectFolder({ folder }: { folder: string }) {
	const t = pngCopy[useLanguage()];
	return (
		<small data-selectable="">
			{t.folder}: <bdi dir="ltr">{folder}</bdi>
		</small>
	);
}

function AssetHash({ sha256 }: { sha256: string }) {
	const t = pngCopy[useLanguage()];
	return (
		<details className={a.hash}>
			<summary>{t.assetHash}</summary>
			<bdi dir="ltr" data-selectable="">
				{sha256}
			</bdi>
		</details>
	);
}

function Review({
	proposal,
	asset,
	position,
	discard,
	apply,
}: ReviewData & { discard: () => void; apply: () => void }) {
	const t = pngCopy[useLanguage()];
	const canvas = useRef<HTMLCanvasElement>(null);
	const { width, height, key, kind, node, bytes, sha256, before, after, existing } = proposal;
	const copy = existing ? t.placement : t;
	const [status, setStatus] = useState<"loading" | "ready" | "failed">(existing ? "ready" : "loading");
	const { image, wave, model } = asset ?? {};
	const facts = model
		? t.model(model.info)
		: wave
			? t.sound(wave.sampleRate, wave.channels, wave.frames)
			: `${width} × ${height} px`;
	useLayoutEffect(() => {
		if (!image) return;
		let active = true;
		async function paint(blob: Blob) {
			const bitmap = await createImageBitmap(blob, { colorSpaceConversion: "none" });
			try {
				if (!active) return;
				const context = canvas.current?.getContext("2d");
				if (!context || bitmap.width !== width || bitmap.height !== height) throw Error();
				context.drawImage(bitmap, 0, 0);
				setStatus("ready");
			} finally {
				bitmap.close();
			}
		}
		void paint(image).catch(() => {
			if (active) setStatus("failed");
		});
		return () => {
			active = false;
		};
	}, [image, width, height]);
	return (
		<>
			<div className={s.preview}>
				{asset &&
					(model ? (
						<ObjPreview model={model} name={key} onPaint={setStatus} />
					) : wave ? (
						<WavPreview wave={wave} name={key} ready={status === "ready"} onPaint={setStatus} />
					) : (
						<canvas
							ref={canvas}
							data-testid="png-preview"
							width={width}
							height={height}
							role="img"
							aria-label={key}
						/>
					))}
				<div className={s.facts}>
					<div data-selectable="">
						{t.placement.node}: {kind} · <bdi dir="ltr">{node}</bdi>
					</div>
					<small data-selectable="">
						{t.position} · <bdi dir="ltr">{position}</bdi>
					</small>
					{asset && (
						<small data-selectable="" data-testid={model ? "obj-facts" : undefined}>
							{facts} · {t.bytes(bytes)}
						</small>
					)}
					{asset && <AssetHash sha256={sha256} />}
				</div>
			</div>
			{wave && <p className={s.audioNote}>{t.muted}</p>}
			<details data-testid="png-diff" open={existing}>
				<summary>{t.diff}</summary>
				<div className={studio.diff}>
					<pre data-selectable="" data-part="before">
						{before}
					</pre>
					<pre data-selectable="" data-part="after">
						{after}
					</pre>
				</div>
			</details>
			<Stack gap="small">
				<p>{copy.terms}</p>
				<small>{copy.undoTerms}</small>
			</Stack>
			{status === "failed" && <Notices issue="invalid" obj={!!model} />}
			<Stack className={studio.reviewButtons} direction="row" wrap="wrap" gap="small">
				<Button type="button" hierarchy="secondary" data-testid="png-discard" onClick={discard}>
					{t.discard}
				</Button>
				<Button
					type="button"
					hierarchy="primary"
					data-testid="png-apply"
					disabled={status !== "ready"}
					onClick={apply}
				>
					{copy.apply}
				</Button>
			</Stack>
		</>
	);
}

function Draft({
	api,
	run,
	target,
	folder,
	scene,
	existing,
	apply,
	focus,
}: {
	api: PngActions;
	run: string;
	target: PngTarget;
	folder: string;
	scene: string;
	existing?: PlacementDraft;
	apply: (edit: PngProposal) => void;
	focus: () => void;
}) {
	const t = pngCopy[useLanguage()];
	const hint = useId();
	const form = useRef<HTMLDivElement>(null);
	const [file, choose] = useState<File>();
	const [stem, rename] = useState("");
	const copy = existing ? t.placement : t;
	const [location, move] = useState(() => {
		const point = existing?.point ?? target;
		const initial = (value: number) => String(existing?.point ? Math.round(value * 1000) / 1000 : value);
		return { x: initial(point.x), y: initial(point.y), z: initial(point.z ?? 0) };
	});
	const is3D = target.kind === "Sprite3D";
	const axes = is3D ? (["x", "y", "z"] as const) : (["x", "y"] as const);
	const values = axes.map((axis) => coordinate(location[axis]));
	const ext = existing ? suffix(existing.key) : file && suffix(file.name);
	const kind = file && !ext ? undefined : nodeKind(target, ext);
	const formatIssue = ext === ".obj" ? "objRoot" : is3D ? "format3D" : "format2D";
	const validFile = file && ext && kind && file.size > 0 && file.size <= maxBytes;
	const validName = /^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(stem) && !reserved.test(stem);
	const validPosition = !values.includes(undefined);
	const valid = (existing ? !!kind : validFile && validName) && validPosition;
	const [review, show] = useState<ReviewData>();
	const [notice, say] = useState<Notice>();
	const [pending, setPending] = useState(false);
	const preparing = useRef(false);
	// A ticket belongs to this one dialog, even if the host replaces its action
	// wrappers on the next frame. Release it on Escape, scope change or unmount.
	const release = useRef<(() => void) | undefined>(undefined);
	useLayoutEffect(() => () => release.current?.(), []);
	function current() {
		return form.current?.closest("dialog")?.open;
	}
	async function prepare() {
		if (!current() || !valid || preparing.current || release.current) return;
		preparing.current = true;
		setPending(true);
		say(undefined);
		const key = existing?.key ?? stem + ext;
		try {
			const [x, y, z] = values;
			let reply: PngResponse;
			let data: ArrayBuffer | undefined;
			if (existing) {
				reply = await api.preparePlacement(run, key, existing.sha256, x!, y!, z);
			} else {
				if (!file) return;
				data = await file.arrayBuffer();
				if (!current()) return;
				if (data.byteLength !== file.size) throw Error();
				reply = await api.prepare(run, key, base64(new Uint8Array(data)), x!, y!, z);
			}
			const { proposal, issue, warning } = reply;
			const discard = () => {
				if (proposal?.ticket) releaseTicket(api, proposal.ticket);
			};
			if (!current()) return discard();
			if (
				issue ||
				!proposal?.ticket ||
				proposal.key !== key ||
				(!existing && proposal.node !== stem) ||
				proposal.scene !== scene ||
				!matchesTarget(proposal, target, existing)
			) {
				discard();
				say({ issue: issue || "stale", warning });
				return;
			}
			release.current = discard;
			const asset = data ? await checkedAsset(data, proposal) : undefined;
			if (!current()) return;
			say({ warning });
			focus();
			const position = axes.map((axis, i) => `${axis.toUpperCase()} ${values[i]}`).join(" · ");
			show({ proposal, asset, position });
		} catch {
			if (current()) {
				release.current?.();
				release.current = undefined;
				say({ issue: "failed" });
			}
		} finally {
			preparing.current = false;
			setPending(false);
		}
	}
	const destination = review?.proposal.key ?? existing?.key ?? (validFile && validName ? stem + ext : undefined);
	const create = ext === ".obj" ? t.createObj : ext === ".wav" ? t.createWav : t.create;
	return (
		<>
			<Stack className={a.destination} gap="xSmall" align="stretch">
				<strong aria-live="polite">{review ? copy.review : copy.destination}</strong>
				<ProjectFolder folder={folder} />
				<div data-selectable="">
					{review ? t.update : t.scene}: <bdi dir="ltr">{scene}</bdi>
					{!review && ext && kind && ` · ${kind}`}
				</div>
				{destination && (
					<div data-testid={existing ? "placement-asset" : undefined}>
						<div data-selectable="">
							{existing ? t.placement.asset : create}: <bdi dir="ltr">{destination}</bdi>
						</div>
						{existing && <AssetHash sha256={existing.sha256} />}
					</div>
				)}
			</Stack>
			<div ref={form} className={s.fields} hidden={!!review}>
				{!existing && (
					<>
						<div className={s.file}>
							<label htmlFor={`${hint}-file`}>{is3D ? t.file3D : t.file}</label>
							<input
								id={`${hint}-file`}
								aria-describedby={`${hint}-limits`}
								type="file"
								data-testid="png-file"
								accept={is3D ? ".png,.wav,.obj" : ".png,.wav"}
								disabled={pending}
								aria-invalid={!!file && !validFile}
								onChange={(e) => {
									const picked = e.currentTarget.files?.[0];
									choose(picked);
									rename(picked && suffix(picked.name) ? suggest(picked.name) : "");
									say(undefined);
								}}
							/>
							<Stack gap="xxSmall" id={`${hint}-limits`}>
								{(!validFile || ext === ".png") && <small>{t.limits}</small>}
								{(!validFile || ext === ".wav") && <small>{t.wavLimits}</small>}
								{is3D && (!validFile || ext === ".obj") && <small>{t.objLimits}</small>}
								{is3D && ext === ".obj" && <small>{t.objFormat}</small>}
							</Stack>
						</div>
						<Field.Root>
							<Field.Label>{t.stem}</Field.Label>
							<Input
								data-testid="png-stem"
								type="text"
								value={stem}
								autoComplete="off"
								spellCheck={false}
								disabled={pending}
								aria-invalid={!!validFile && !validName}
								aria-describedby={hint}
								onValueChange={(text) => {
									rename(text);
									say(undefined);
								}}
							/>
							<small id={hint}>{t.nameHint}</small>
						</Field.Root>
					</>
				)}
				{existing?.point && is3D && <small>{t.placement.projected}</small>}
				<fieldset className={studio.axes}>
					<legend>{t.position}</legend>
					{axes.map((axis, i) => (
						<Field.Root key={axis} data-axis={axis}>
							<Field.Label>{axis.toUpperCase()}</Field.Label>
							<Field.Control
								data-testid={`png-${axis}`}
								type="text"
								inputMode="decimal"
								value={location[axis]}
								autoComplete="off"
								disabled={pending}
								aria-invalid={values[i] === undefined}
								aria-describedby={`${hint}-axes`}
								onValueChange={(text) => {
									move({ ...location, [axis]: text });
									say(undefined);
								}}
							/>
						</Field.Root>
					))}
				</fieldset>
				<small id={`${hint}-axes`} className={validPosition ? undefined : s.error}>
					{t.axisHint}
				</small>
				<p>{copy.consent}</p>
				<Notices
					existing={!!existing}
					obj={ext === ".obj"}
					issue={
						!kind
							? formatIssue
							: file && !validFile
								? "invalid"
								: validFile && !validName
									? "name"
									: notice?.issue
					}
					warning={review ? undefined : notice?.warning}
				/>
				<Button
					type="button"
					className={s.prepare}
					hierarchy="primary"
					data-testid="png-prepare"
					disabled={!valid || pending}
					pending={pending}
					onClick={prepare}
				>
					{copy.prepare}
				</Button>
			</div>
			{review && (
				<Review
					{...review}
					discard={() => {
						release.current?.();
						release.current = undefined;
						show(undefined);
						say(undefined);
						focus();
					}}
					apply={() => {
						if (!release.current || !current()) return;
						release.current = undefined;
						apply(review.proposal);
					}}
				/>
			)}
			{review && <Notices warning={notice?.warning} />}
		</>
	);
}

// The Undo receipt is local to this project, not to a run, scene or dialog.
export function PngImport(props: Props) {
	return <ProjectImport key={props.folder} {...props} />;
}

function Refresh({ reload }: { reload: () => void }) {
	const t = pngCopy[useLanguage()];
	return (
		<>
			<p data-testid="png-stale">{t.refresh}</p>
			<Button type="button" hierarchy="secondary" data-testid="png-reload" onClick={reload}>
				{t.reload}
			</Button>
		</>
	);
}

// Keep a write's result and recovery information attached to the original
// files. Never pass a late failure into an unrelated new upload form.
function WriteStatus({
	result,
	scene,
	refresh,
	reload,
	undo,
	finish,
	acknowledge,
	focus,
}: {
	result: Write;
	scene: string;
	refresh: boolean;
	reload: () => void;
	undo: () => void;
	finish: () => void;
	acknowledge: () => void;
	focus: () => void;
}) {
	const t = pngCopy[useLanguage()];
	const [forget, confirm] = useState(false);
	const { key, node, kind, receipt, issue, warning, pending, existing } = result;
	const copy = existing ? t.placement : t;
	const applied = existing
		? copy.applied
		: key.endsWith(".obj")
			? t.objApplied
			: key.endsWith(".wav")
				? t.wavApplied
				: t.applied;
	const same = result.scene === scene;
	function showConfirmation(value: boolean) {
		focus();
		confirm(value);
	}
	return (
		<>
			{pending ? (
				<output data-testid="png-saving">{t.saving}</output>
			) : issue ? (
				<strong data-testid="png-write-error">{receipt ? t.undoFailed : copy.applyFailed}</strong>
			) : (
				<strong data-testid={receipt ? "png-receipt" : "png-undone"} aria-live="polite">
					{receipt ? applied : copy.undone}
				</strong>
			)}
			<div className={s.facts} data-selectable="">
				<bdi dir="ltr">{key}</bdi>
				<div>
					{t.scene}: <bdi dir="ltr">{result.scene}</bdi>
				</div>
				<small>
					{kind} · <bdi dir="ltr">{node}</bdi>
				</small>
			</div>
			{!same && <p>{copy.otherScene}</p>}
			<Notices issue={issue} warning={warning} undo={!!receipt} obj={key.endsWith(".obj")} existing={existing} />
			{warning && (
				<Button type="button" hierarchy="secondary" data-testid="png-acknowledge" onClick={acknowledge}>
					{t.acknowledge}
				</Button>
			)}
			{!warning && !pending && same && !forget && refresh && <Refresh reload={reload} />}
			{!warning &&
				!pending &&
				receipt &&
				(forget ? (
					<>
						<p>{copy.forget}</p>
						<Stack key="confirm" direction="row" wrap="wrap" gap="small" className={studio.reviewButtons}>
							<Button type="button" hierarchy="secondary" onClick={() => showConfirmation(false)}>
								{t.cancel}
							</Button>
							<Button
								type="button"
								hierarchy="secondary"
								semantic="negative"
								data-testid="png-confirm-finish"
								onClick={finish}
							>
								{t.confirm}
							</Button>
						</Stack>
					</>
				) : (
					<>
						<hr />
						<small>{copy.undoTerms}</small>
						<p>{copy.undoEffect}</p>
						<Stack key="manage" direction="row" wrap="wrap" gap="small" className={studio.reviewButtons}>
							<Button
								type="button"
								data-testid="png-finish"
								hierarchy="tertiary"
								onClick={() => showConfirmation(true)}
							>
								{t.finish}
							</Button>
							<Button
								type="button"
								data-testid="png-undo"
								hierarchy="secondary"
								disabled={issue === "expired"}
								onClick={undo}
							>
								{copy.undo}
							</Button>
						</Stack>
					</>
				))}
		</>
	);
}

function ProjectImport({ api, run, target, scene, folder, locked, reload, placement, onPlacementReady }: Props) {
	const t = pngCopy[useLanguage()];
	const dialog = useRef<HTMLDialogElement>(null);
	const close = useRef<HTMLButtonElement>(null);
	const [result, setResult] = useState<Write>();
	const writing = useRef(false);
	const [opened, view] = useState<{ scene: string; scope: string; placement?: PlacementDraft }>();
	const scope = JSON.stringify([run, target?.kind, target?.x, target?.y, target?.z]);
	// A receipt and a launch have different lifetimes. Neither Finish nor
	// closing an Undo result makes the already-running package current again.
	const latestRun = useRef(run);
	const [outdated, invalidate] = useState<(string | undefined)[]>([]);
	useLayoutEffect(() => {
		if (run) latestRun.current = run;
	}, [run]);
	const stale = stalePackage(run, outdated);
	const available = !locked && !!((run && target) || result || stale);
	const open = available && opened?.scene === scene && (opened.scope === scope || !!result);
	useLayoutEffect(() => {
		if (!open) {
			if (opened) view(undefined);
		} else if (!dialog.current?.open) dialog.current?.showModal();
	}, [open, opened]);
	const ready = available && !opened && !result && !stale;
	const notify = useEffectEvent((value: boolean) => onPlacementReady?.(value));
	useLayoutEffect(() => {
		notify(ready);
	}, [ready]);
	useLayoutEffect(() => () => notify(false), []);
	// Treat a request as a gesture, not a persistent mode. Consume its ID even
	// if busy or invalid, so closing, unlocking or reloading cannot replay it.
	const lastPlacement = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		if (typeof placement?.id !== "string" || !placement.id.trim() || lastPlacement.current === placement.id) return;
		lastPlacement.current = placement.id;
		if (!ready || !run || !target || placement.run !== run || !validPlacement(placement, target)) return;
		view({ scene, scope, placement: { ...placement } });
	}, [placement, ready, run, target, scene, scope]);
	function focus() {
		close.current?.focus();
		if (dialog.current) dialog.current.scrollTop = 0;
	}
	function dismiss() {
		if (writing.current || result?.pending) return;
		dialog.current?.close();
		view(undefined);
		if (result && !result.receipt && !result.warning) setResult(undefined);
	}
	function refresh() {
		if (writing.current || !dialog.current?.open) return;
		dismiss();
		reload();
	}
	function finish() {
		if (writing.current || !dialog.current?.open || !result?.receipt) return;
		releaseTicket(api, result.receipt);
		setResult(undefined);
		dismiss();
	}
	async function save(edit?: PngProposal) {
		if (writing.current || !dialog.current?.open) return;
		if (
			edit
				? result ||
					stale ||
					!run ||
					!target ||
					opened?.scope !== scope ||
					edit.scene !== scene ||
					!matchesTarget(edit, target, opened.placement)
				: !result?.receipt
		)
			return;
		const { key, scene: original, kind, node, existing } = edit ?? result!;
		const file = { key, scene: original, kind, node, existing };
		const receipt = result?.receipt;
		const started = run ?? latestRun.current;
		writing.current = true;
		setResult({ ...file, receipt, pending: true });
		focus();
		let reply: PngResponse;
		try {
			reply = edit ? await api.apply(edit.ticket) : await api.undo(receipt!);
		} catch {
			reply = { issue: "failed" };
		}
		const { warning } = reply;
		if (edit ? reply.receipt : reply.done) {
			// Also guard a launch that arrived while this write was in flight.
			invalidate([started, latestRun.current]);
			setResult({ ...file, receipt: edit ? reply.receipt : undefined, warning });
		} else {
			if (edit) releaseTicket(api, edit.ticket);
			const issue = reply.issue || "failed";
			if (issue === "stale" || issue === "failed" || warning) invalidate([started, latestRun.current]);
			setResult({ ...file, receipt, issue, warning });
		}
		writing.current = false;
	}
	if (!available) return null;
	const copy = opened?.placement || result?.existing ? t.placement : t;
	const status = result?.pending
		? t.saving
		: result?.issue || result?.warning
			? copy.attention
			: result?.receipt
				? copy.undo
				: stale
					? t.reload
					: undefined;
	const label = status ? [t.open, status].join(" · ") : t.open;
	return (
		<>
			<Button
				type="button"
				hierarchy="secondary"
				density="compact"
				data-testid="png-open"
				className={`${s.trigger} ${a.import}`}
				aria-label={label}
				aria-haspopup="dialog"
				title={label}
				onKeyDownCapture={preventRepeat}
				onClick={(e) => {
					if (e.detail > 1 || opened) return;
					view({ scene, scope });
				}}
			>
				{t.open}
				{result?.pending ? " …" : result?.issue || result?.warning ? " !" : ""}
			</Button>
			{open && (
				<dialog
					ref={dialog}
					className={`${studio.reviewDialog} ${s.dialog}`}
					data-testid="png-dialog"
					aria-label={copy.title}
					onClose={(e) => {
						if (e.currentTarget === dialog.current && !e.currentTarget.open) dismiss();
					}}
					onCancel={(e) => {
						// Canceling the native file picker should not dismiss the import.
						if (e.target !== e.currentTarget) return;
						e.preventDefault();
						dismiss();
					}}
					onKeyDownCapture={(e) => {
						preventRepeat(e);
						if (e.key === "Escape" && !e.nativeEvent.isComposing && e.target instanceof HTMLButtonElement) {
							e.preventDefault();
							e.stopPropagation();
							dismiss();
						}
					}}
					onClickCapture={(e) => {
						// A quick second tap can rotate or stop a preview, never approve a write.
						if (
							e.detail > 1 &&
							e.target instanceof Element &&
							e.target.closest("button:not([data-wav-stop], [data-obj-control])")
						) {
							e.preventDefault();
							e.stopPropagation();
						}
					}}
				>
					<Stack className={studio.reviewTitle} direction="row" align="center" gap="small">
						<strong>{copy.title}</strong>
						<IconButton
							ref={close}
							type="button"
							data-testid="png-close"
							aria-label={t.close}
							title={t.close}
							disabled={result?.pending}
							focusableWhenDisabled={result?.pending}
							onClick={dismiss}
						>
							<CloseIcon />
						</IconButton>
					</Stack>
					{(result || stale) && <ProjectFolder folder={folder} />}
					{result ? (
						<WriteStatus
							result={result}
							scene={scene}
							refresh={stale || !run}
							reload={refresh}
							undo={() => save()}
							finish={finish}
							acknowledge={() => {
								focus();
								setResult({ ...result, warning: undefined });
							}}
							focus={focus}
						/>
					) : stale ? (
						<Refresh reload={refresh} />
					) : (
						run &&
						target && (
							<Draft
								api={api}
								run={run}
								target={target}
								folder={folder}
								scene={scene}
								existing={opened.placement}
								apply={save}
								focus={focus}
							/>
						)
					)}
				</dialog>
			)}
		</>
	);
}
