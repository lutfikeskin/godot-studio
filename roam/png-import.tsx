import { Button, Field, IconButton, Input, Stack } from "@earendil-works/elanor-react";
import { CloseIcon } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { localizeIssue } from "./issues.ts";
import { useLanguage } from "./locale.tsx";
import { type PngActions, type PngProposal, type PngResponse, type PngTarget, stalePackage } from "./png-api.ts";
import { pngCopy } from "./png-copy.ts";
import s from "./png-import.module.css";
import studio from "./studio.module.css";

type Props = {
	api: PngActions;
	run?: string;
	target?: PngTarget;
	scene: string;
	folder: string;
	locked: boolean;
	reload: () => void;
};
type Notice = Pick<PngResponse, "issue" | "warning">;
type Write = Pick<PngProposal, "scene" | "key" | "kind" | "node"> &
	Notice & {
		pending?: boolean;
		receipt?: string;
	};
const reserved = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;

function suggest(name: string) {
	const stem =
		name
			.split(/[\\/]/)
			.at(-1)!
			.slice(0, -4)
			.replace(/[^a-zA-Z0-9_]+/g, "_") || "Sprite";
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

function Notices({ issue, warning, undo }: Notice & { undo?: boolean }) {
	const lang = useLanguage();
	const t = pngCopy[lang];
	const code = undo && issue === "expired" ? "undoExpired" : issue;
	return (
		<>
			{code && (
				<p role="alert" className={s.error} data-testid="png-error">
					{Object.hasOwn(t.issues, code) ? t.issues[code as keyof typeof t.issues] : t.issues.failed}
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
async function checkedImage(data: ArrayBuffer, proposal: PngProposal) {
	const { width, height, sha256, bytes } = proposal;
	const header = new DataView(data);
	if (
		bytes !== data.byteLength ||
		!/^[a-f0-9]{64}$/.test(sha256) ||
		String.fromCharCode(...new Uint8Array(data, 0, 16)) !== "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR" ||
		width < 1 ||
		width > 512 ||
		height < 1 ||
		height > 512 ||
		header.getUint32(16) !== width ||
		header.getUint32(20) !== height
	)
		throw Error();
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	if (Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("") !== sha256) throw Error();
	return new Blob([data], { type: "image/png" });
}

function Review({
	proposal,
	image,
	position,
	discard,
	apply,
}: {
	proposal: PngProposal;
	image: Blob;
	position: string;
	discard: () => void;
	apply: () => void;
}) {
	const t = pngCopy[useLanguage()];
	const canvas = useRef<HTMLCanvasElement>(null);
	const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
	const { width, height, key, scene, kind, node, bytes, sha256, before, after } = proposal;
	useLayoutEffect(() => {
		let active = true;
		async function paint() {
			const bitmap = await createImageBitmap(image, { colorSpaceConversion: "none" });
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
		void paint().catch(() => {
			if (active) setStatus("failed");
		});
		return () => {
			active = false;
		};
	}, [image, width, height]);
	return (
		<>
			<strong aria-live="polite">{t.review}</strong>
			<div className={s.preview} data-selectable="">
				<canvas ref={canvas} data-testid="png-preview" width={width} height={height} role="img" aria-label={key} />
				<div className={s.facts}>
					<div>
						{t.create}: <bdi dir="ltr">{key}</bdi>
					</div>
					<small>
						{width} × {height} px · {t.bytes(bytes)}
					</small>
					<small>
						SHA-256 · <bdi dir="ltr">{sha256}</bdi>
					</small>
					<div>
						{t.update}: <bdi dir="ltr">{scene}</bdi>
					</div>
					<small>
						{kind} · <bdi dir="ltr">{node}</bdi>
					</small>
					<small>
						{t.position} · <bdi dir="ltr">{position}</bdi>
					</small>
				</div>
			</div>
			<details data-testid="png-diff">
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
			<p>{t.terms}</p>
			<small>{t.undoTerms}</small>
			{status === "failed" && <Notices issue="invalid" />}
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
					{t.apply}
				</Button>
			</Stack>
		</>
	);
}

function Draft({
	api,
	run,
	target,
	scene,
	apply,
	focus,
}: {
	api: PngActions;
	run: string;
	target: PngTarget;
	scene: string;
	apply: (edit: PngProposal) => void;
	focus: () => void;
}) {
	const t = pngCopy[useLanguage()];
	const hint = useId();
	const form = useRef<HTMLDivElement>(null);
	const [file, choose] = useState<File>();
	const [stem, rename] = useState("");
	const [location, move] = useState({ x: String(target.x), y: String(target.y), z: String(target.z ?? 0) });
	const axes = target.kind === "Sprite3D" ? (["x", "y", "z"] as const) : (["x", "y"] as const);
	const values = axes.map((axis) => coordinate(location[axis]));
	const validFile = file && /\.png$/i.test(file.name) && file.size > 0 && file.size <= 131_072;
	const validName = /^[A-Za-z_][A-Za-z0-9_]{0,59}$/.test(stem) && !reserved.test(stem);
	const validPosition = !values.includes(undefined);
	const valid = validFile && validName && validPosition;
	const [review, show] = useState<{ proposal: PngProposal; image: Blob; position: string }>();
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
		if (!current() || !valid || !file || preparing.current || release.current) return;
		preparing.current = true;
		setPending(true);
		say(undefined);
		const key = `${stem}.png`;
		try {
			const data = await file.arrayBuffer();
			if (!current()) return;
			if (data.byteLength !== file.size) throw Error();
			const [x, y, z] = values;
			const { proposal, issue, warning } = await api.prepare(run, key, base64(new Uint8Array(data)), x!, y!, z);
			const discard = () => {
				if (proposal?.ticket) releaseTicket(api, proposal.ticket);
			};
			if (!current()) return discard();
			if (
				issue ||
				!proposal?.ticket ||
				proposal.key !== key ||
				proposal.node !== stem ||
				proposal.scene !== scene ||
				proposal.kind !== target.kind
			) {
				discard();
				say({ issue: issue || "stale", warning });
				return;
			}
			release.current = discard;
			const image = await checkedImage(data, proposal);
			if (!current()) return;
			say({ warning });
			focus();
			const position = axes.map((axis, i) => `${axis.toUpperCase()} ${values[i]}`).join(" · ");
			show({ proposal, image, position });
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
	return (
		<>
			<div ref={form} className={s.fields} hidden={!!review}>
				<div data-selectable="">
					{t.scene}: <bdi dir="ltr">{scene}</bdi> · {target.kind}
				</div>
				<label className={s.file}>
					{t.file}
					<input
						type="file"
						data-testid="png-file"
						accept=".png"
						disabled={pending}
						aria-invalid={!!file && !validFile}
						onChange={(e) => {
							const picked = e.currentTarget.files?.[0];
							choose(picked);
							rename(picked && /\.png$/i.test(picked.name) ? suggest(picked.name) : "");
							say(undefined);
						}}
					/>
					<small>{t.limits}</small>
				</label>
				<Field.Root>
					<Field.Label>{t.stem}</Field.Label>
					<Input
						data-testid="png-stem"
						type="text"
						value={stem}
						autoComplete="off"
						spellCheck={false}
						disabled={pending}
						aria-invalid={!!file && !validName}
						aria-describedby={hint}
						onValueChange={(text) => {
							rename(text);
							say(undefined);
						}}
					/>
					<small id={hint}>{t.nameHint}</small>
				</Field.Root>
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
				<p>{t.consent}</p>
				<Notices
					issue={file && !validFile ? "invalid" : validFile && !validName ? "name" : notice?.issue}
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
					{t.prepare}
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
	const { key, node, kind, receipt, issue, warning, pending } = result;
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
				<strong data-testid="png-write-error">{receipt ? t.undoFailed : t.applyFailed}</strong>
			) : (
				<strong data-testid={receipt ? "png-receipt" : "png-undone"} aria-live="polite">
					{receipt ? t.applied : t.undone}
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
			{!same && <p>{t.otherScene}</p>}
			<Notices issue={issue} warning={warning} undo={!!receipt} />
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
						<p>{t.forget}</p>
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
						<small>{t.undoTerms}</small>
						<p>{t.undoEffect}</p>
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
								{t.undo}
							</Button>
						</Stack>
					</>
				))}
		</>
	);
}

function ProjectImport({ api, run, target, scene, folder, locked, reload }: Props) {
	const t = pngCopy[useLanguage()];
	const dialog = useRef<HTMLDialogElement>(null);
	const close = useRef<HTMLButtonElement>(null);
	const [result, setResult] = useState<Write>();
	const writing = useRef(false);
	const [opened, view] = useState<{ scene: string; scope: string }>();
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
		if (!open) view(undefined);
		else if (!dialog.current?.open) dialog.current?.showModal();
	}, [open]);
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
		if (edit ? result || stale || !run || edit.scene !== scene || edit.kind !== target?.kind : !result?.receipt)
			return;
		const { key, scene: original, kind, node } = edit ?? result!;
		const file = { key, scene: original, kind, node };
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
	const status = result?.pending
		? t.saving
		: result?.issue || result?.warning
			? t.attention
			: result?.receipt
				? t.undo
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
				className={s.trigger}
				aria-label={label}
				aria-haspopup="dialog"
				title={label}
				onKeyDownCapture={preventRepeat}
				onClick={(e) => {
					if (e.detail > 1) return;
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
					aria-label={t.title}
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
						if (e.detail > 1 && e.target instanceof Element && e.target.closest("button")) {
							e.preventDefault();
							e.stopPropagation();
						}
					}}
				>
					<Stack className={studio.reviewTitle} direction="row" align="center" gap="small">
						<strong>{t.title}</strong>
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
					<small data-selectable="">
						{t.folder}: <bdi dir="ltr">{folder}</bdi>
					</small>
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
						target && <Draft api={api} run={run} target={target} scene={scene} apply={save} focus={focus} />
					)}
				</dialog>
			)}
		</>
	);
}
