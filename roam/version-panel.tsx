import { Button, Field, IconButton, Input, Stack } from "@earendil-works/elanor-react";
import { ArrowBackIcon, ChevronRightIcon, CloseIcon, HistoryIcon } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, memo, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "./locale.tsx";
import studio from "./studio.module.css";
import { versionCopy } from "./version-copy.ts";
import { changes, checkedZip, complete, sameSource } from "./version-files.ts";
import s from "./version-panel.module.css";
import {
	type VersionActions,
	type VersionFile,
	type VersionIssue,
	type VersionReview,
	type VersionSummary,
	versionLabelLimit,
} from "./versions.ts";

type Props = { api: VersionActions; folder?: string; scene?: string; locked?: boolean };
type Page =
	| { kind: "review"; source: VersionReview; files: VersionFile[]; problem?: never }
	| ({ kind: "detail" | "confirm"; source: VersionSummary } & (
			| { files: VersionFile[]; problem?: never }
			| { files?: never; problem: "missing" | "damaged" }
	  ));
type Job = "history" | "prepare" | "inspect" | "compare" | "save" | "download" | "remove";
type Notice = "saved" | "deleted" | "downloaded";

function freshPress(e: KeyboardEvent<HTMLElement>) {
	if (
		e.repeat &&
		(e.key === "Enter" || e.key === " ") &&
		!e.nativeEvent.isComposing &&
		(e.target instanceof HTMLButtonElement || (e.target instanceof HTMLElement && e.target.tagName === "SUMMARY"))
	) {
		e.preventDefault();
		e.stopPropagation();
	}
}

function discard(api: VersionActions, ticket: string) {
	// The server also expires abandoned reviews if the connection is lost.
	void api.discard(ticket).catch(() => {});
}

function download(blob: Blob, digest: string) {
	const url = URL.createObjectURL(blob);
	try {
		const link = document.createElement("a");
		link.href = url;
		link.download = `godot-version-${digest.slice(0, 8)}.zip`;
		link.click();
	} finally {
		setTimeout(() => URL.revokeObjectURL(url), 30000);
	}
}

// Live Inspector updates shouldn't redraw hundreds of unchanged fingerprints.
const FileList = memo(function FileList({ files, before }: { files: VersionFile[]; before?: VersionFile[] }) {
	const t = versionCopy[useLanguage()];
	const diff = before && changes(before, files);
	if (diff && !diff.length) return <output data-testid="versions-diff">{t.unchanged}</output>;
	function row(key: string, old?: VersionFile, next?: VersionFile, kind?: "added" | "removed" | "changed") {
		return (
			<li key={key} data-change={kind}>
				<details>
					<summary title="SHA-256">
						<span className={s.line}>
							<span>
								{kind && <strong>{t[kind]} · </strong>}
								<bdi dir="ltr">{key}</bdi>
							</span>
							<small>
								{old && t.bytes(old.bytes)}
								{old && next && " → "}
								{next && t.bytes(next.bytes)}
							</small>
						</span>
					</summary>
					<div className={s.info} data-selectable="">
						{old && (
							<small>
								{t.before} · SHA-256 <bdi dir="ltr">{old.sha256}</bdi>
							</small>
						)}
						{next && (
							<small>
								{kind && `${t.after} · `}SHA-256 <bdi dir="ltr">{next.sha256}</bdi>
							</small>
						)}
					</div>
				</details>
			</li>
		);
	}
	return (
		<ul className={s.files} data-testid={diff ? "versions-diff" : "versions-files"}>
			{diff
				? diff.map(({ key, old, next, kind }) => row(key, old, next, kind))
				: files.map((file) => row(file.key, undefined, file))}
		</ul>
	);
});

function Approval({ busy, saving, save }: { busy: boolean; saving: boolean; save: (label: string) => void }) {
	const t = versionCopy[useLanguage()];
	const hint = useId();
	const [name, rename] = useState("");
	const label = name.trim();
	const valid =
		label.length > 0 && label.length <= versionLabelLimit && !/[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(label);
	return (
		<>
			<p className={s.note}>{t.persist}</p>
			<div className={s.approval}>
				<Field.Root>
					<Field.Label>{t.name}</Field.Label>
					<Input
						data-testid="versions-name"
						value={name}
						onValueChange={rename}
						autoComplete="off"
						disabled={saving}
						aria-invalid={!!name && !valid}
						aria-describedby={hint}
					/>
					<small id={hint}>{t.hint}</small>
				</Field.Root>
				<Button
					type="button"
					className={s.save}
					data-testid="versions-save"
					hierarchy="primary"
					disabled={busy || !valid}
					pending={saving}
					onClick={() => valid && save(label)}
				>
					{t.save}
				</Button>
			</div>
		</>
	);
}

function VersionDialog({ api, folder, scene, hide }: Props & { hide: () => void }) {
	const lang = useLanguage();
	const t = versionCopy[lang];
	const dialog = useRef<HTMLDialogElement>(null);
	const close = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const body = useRef<HTMLDivElement>(null);
	const [history, setHistory] = useState<VersionSummary[]>();
	const [page, show] = useState<Page>();
	const [base, compare] = useState<{ source: VersionSummary; files: VersionFile[] }>();
	const [issue, fail] = useState<VersionIssue>();
	const [notice, say] = useState<Notice>();
	const [pending, setPending] = useState<Job>();
	const request = useRef<{ job: Job } | undefined>(undefined);
	const release = useRef<((consumed?: boolean) => void) | undefined>(undefined);
	const busy = !!pending;
	const writing = pending === "save" || pending === "remove";

	function focus() {
		close.current?.focus({ preventScroll: true });
		// In short windows the actions and body scroll together. Always reset
		// both regions so confirmation starts at the exact entry's identity.
		if (panel.current) panel.current.scrollTop = 0;
		if (body.current) body.current.scrollTop = 0;
	}
	function move(next?: Page) {
		focus();
		show(next);
		compare(undefined);
		fail(undefined);
		say(undefined);
	}
	function back() {
		if (request.current?.job === "save" || request.current?.job === "remove") return;
		request.current = undefined;
		setPending(undefined);
		release.current?.();
		move();
	}
	function dismiss() {
		if (request.current?.job === "save" || request.current?.job === "remove") return;
		dialog.current?.close();
		hide();
	}
	// Each request belongs to this open dialog and this step. Back can cancel
	// a read, including ZIP verification; it can't cancel a confirmed mutation.
	async function run(job: Job, task: (current: () => boolean) => Promise<VersionIssue | undefined>) {
		if (request.current || !dialog.current?.open) return;
		const token = { job };
		const current = () => request.current === token && !!dialog.current?.open;
		request.current = token;
		setPending(job);
		fail(undefined);
		say(undefined);
		let error: VersionIssue | undefined;
		try {
			error = await task(current);
		} catch {
			error = "failed";
		}
		if (!current()) return;
		request.current = undefined;
		setPending(undefined);
		if (error) {
			// A rejected or interrupted save may have left the ticket unused.
			if (job === "save" && page?.kind === "review") discard(api, page.source.ticket);
			if (error === "access") setHistory(undefined);
			if (job === "save" || job === "remove" || error === "access") back();
			else focus();
			fail(error);
		}
	}
	function refresh() {
		void run("history", async (current) => {
			const result = await api.list();
			if (!current()) return;
			if (result.issue || !result.history) return result.issue ?? "failed";
			setHistory(result.history);
		});
	}
	// Host action wrappers and language can change while the dialog is open.
	// Only opening it (or choosing Refresh) should read the history.
	const initial = useEffectEvent(refresh);
	useLayoutEffect(() => {
		if (!dialog.current?.open) {
			dialog.current?.showModal();
			initial();
		}
		return () => release.current?.();
	}, []);

	function prepare() {
		if (!folder || !scene || page || release.current) return;
		void run("prepare", async (current) => {
			const { preview, issue } = await api.prepare(folder, scene);
			if (
				!current() ||
				issue ||
				!preview?.ticket ||
				preview.folder !== folder ||
				preview.scene !== scene ||
				!complete(preview, preview.files)
			) {
				if (preview?.ticket) discard(api, preview.ticket);
				return issue ?? "stale";
			}
			const timer = setTimeout(() => {
				back();
				fail("expired");
			}, 180_000);
			release.current = (consumed) => {
				clearTimeout(timer);
				release.current = undefined;
				if (!consumed) discard(api, preview.ticket);
			};
			move({ kind: "review", source: preview, files: preview.files });
		});
	}
	function save(label: string) {
		if (page?.kind !== "review" || !release.current) return;
		const review = page.source;
		void run("save", async (current) => {
			release.current?.(true);
			focus();
			const { saved, issue } = await api.save(review.ticket, label);
			if (!current()) return;
			if (issue || !saved || !sameSource(saved, review) || saved.label !== label) return issue ?? "failed";
			setHistory((rows) => [saved, ...(rows ?? [])]);
			move();
			say("saved");
		});
	}
	function inspect(entry: VersionSummary) {
		if (scope !== undefined && entry.folder !== scope) return;
		void run(page ? "compare" : "inspect", async (current) => {
			compare(undefined);
			const { detail, issue } = await api.inspect(entry.id);
			if (!current()) return;
			// Keep the selected history record available for guarded deletion
			// even if its archive is lost. A comparison never changes the target.
			if (!page && (issue === "damaged" || issue === "missing")) {
				move({ kind: "detail", source: entry, problem: issue });
				return;
			}
			if (issue || !detail) return issue ?? "failed";
			const { summary, files } = detail;
			if (
				summary.id !== entry.id ||
				summary.label !== entry.label ||
				summary.created !== entry.created ||
				!sameSource(entry, summary)
			)
				return "damaged";
			if (!complete(summary, files)) {
				if (page) return "damaged";
				move({ kind: "detail", source: entry, problem: "damaged" });
				return;
			}
			if (page) compare({ source: summary, files });
			else move({ kind: "detail", source: summary, files });
		});
	}
	function fetchZip() {
		if (page?.kind !== "detail" || page.problem) return;
		const { source } = page;
		void run("download", async (current) => {
			const { zip, issue } = await api.download(source.id);
			if (!current()) return;
			if (issue && issue !== "damaged" && issue !== "missing") return issue;
			const blob = !issue && zip && (await checkedZip(zip, source).catch(() => undefined));
			if (!current()) return;
			if (!blob) {
				move({ kind: "detail", source, problem: issue ?? "damaged" });
				return;
			}
			download(blob, source.digest);
			say("downloaded");
		});
	}
	function remove() {
		if (page?.kind !== "confirm") return;
		const { id, digest } = page.source;
		void run("remove", async (current) => {
			focus();
			const { done, issue } = await api.remove(id, digest);
			if (!current()) return;
			if (issue || !done) return issue ?? "failed";
			setHistory((rows) => rows?.filter((row) => row.id !== id));
			move();
			say("deleted");
		});
	}

	const title = page ? t[page.kind] : folder ? t.history : t.all;
	const error = page?.problem
		? t.archive[page.problem]
		: issue && (Object.hasOwn(t.issues, issue) ? t.issues[issue] : t.issues.failed);
	const saved = page && page.kind !== "review" ? page.source : undefined;
	const scope = page?.source.folder ?? folder;
	const entries = (history ?? [])
		.filter((row) => (scope === undefined || row.folder === scope) && row.id !== saved?.id)
		.sort((a, b) => b.created - a.created);
	const date = (row: VersionSummary) => new Date(row.created).toLocaleString(lang);
	return (
		<dialog
			ref={dialog}
			lang={lang}
			dir="ltr"
			className={`${studio.reviewDialog} ${s.dialog}`}
			data-testid="versions-dialog"
			aria-label={title}
			onCancel={(e) => {
				e.preventDefault();
				dismiss();
			}}
			onClose={hide}
			onKeyDownCapture={(e) => {
				freshPress(e);
				if (e.key === "Escape" && e.target instanceof HTMLButtonElement && !e.nativeEvent.isComposing) {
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
			<Stack direction="row" align="center" gap="small" className={`${studio.reviewTitle} ${s.head}`}>
				{page && (
					<IconButton
						type="button"
						data-testid="versions-back"
						title={t.back}
						aria-label={t.back}
						disabled={writing}
						onClick={back}
					>
						<ArrowBackIcon />
					</IconButton>
				)}
				<strong>{title}</strong>
				<IconButton
					ref={close}
					type="button"
					data-testid="versions-close"
					title={t.close}
					aria-label={t.close}
					disabled={writing}
					focusableWhenDisabled={writing}
					onClick={dismiss}
				>
					<CloseIcon />
				</IconButton>
			</Stack>
			<div ref={panel} className={s.page} aria-busy={busy} data-testid={`versions-${page?.kind ?? "history"}`}>
				<div className={s.body} ref={body} data-testid="versions-body">
					{error && (
						<p role="alert" className={s.error} data-testid="versions-error">
							{error}
						</p>
					)}
					{notice && <output className={s.note}>{t[notice]}</output>}
					{saved && (
						<div className={s.label} data-selectable="">
							<strong>
								<bdi>{saved.label}</bdi>
							</strong>
							<small>{date(saved)}</small>
						</div>
					)}
					{scope && (
						<div data-selectable="">
							{t.folder}: <bdi dir="ltr">{scope}</bdi>
						</div>
					)}
					{!page ? (
						<>
							<div className={s.info}>
								<p>{t.private}</p>
								{history && <small>{t.quota(history.length)}</small>}
							</div>
							<Stack direction="row" gap="small" wrap="wrap" className={studio.reviewButtons}>
								<Button
									type="button"
									density="compact"
									hierarchy="secondary"
									disabled={busy}
									pending={pending === "history"}
									data-testid="versions-refresh"
									onClick={refresh}
								>
									{t.refresh}
								</Button>
								{folder && scene && (
									<Button
										type="button"
										hierarchy="primary"
										density="compact"
										disabled={busy || !history}
										pending={pending === "prepare"}
										data-testid="versions-prepare"
										onClick={prepare}
									>
										{t.review}
									</Button>
								)}
							</Stack>
							{pending === "history" ? (
								<output>{t.loading}</output>
							) : history && !entries.length ? (
								<small>{folder ? t.empty : t.emptyAll}</small>
							) : null}
							{!!entries.length && (
								<ul className={s.history}>
									{entries.map((row) => (
										<li key={row.id}>
											<button
												type="button"
												data-testid="versions-item"
												disabled={busy}
												onClick={() => inspect(row)}
											>
												<span className={s.info}>
													<span className={s.label}>
														<strong>
															<bdi>{row.label}</bdi>
														</strong>
														<small>{date(row)}</small>
													</span>
													{!folder && <bdi dir="ltr">{row.folder}</bdi>}
													<small>
														{t.files(row.count)} · ZIP {t.bytes(row.bytes)} ·{" "}
														<bdi dir="ltr">{row.digest.slice(0, 8)}</bdi>
													</small>
												</span>
												<ChevronRightIcon />
											</button>
										</li>
									))}
								</ul>
							)}
						</>
					) : (
						<>
							{page.kind === "review" && <p className={s.note}>{t.scope}</p>}
							<div className={s.info} data-selectable="">
								{(page.kind === "confirm" || page.problem) && (
									<small>
										{t.versionId}: <bdi dir="ltr">{page.source.id}</bdi>
									</small>
								)}
								<div>
									{t.main}: <bdi dir="ltr">{page.source.main}</bdi>
								</div>
								<div>
									{t.scene}: <bdi dir="ltr">{page.source.scene}</bdi>
								</div>
								<strong>
									{t.files(page.source.count)} · ZIP {t.bytes(page.source.bytes)}
								</strong>
								<small>
									ZIP SHA-256 · <bdi dir="ltr">{page.source.digest}</bdi>
								</small>
							</div>
							{page.kind !== "confirm" && !page.problem && (
								<>
									{!!entries.length && (
										<label className={s.compare}>
											{t.compare}
											<select
												className={studio.select}
												data-testid="versions-compare"
												disabled={busy}
												value={base?.source.id ?? ""}
												onChange={(e) => {
													const entry = entries.find((r) => r.id === e.currentTarget.value);
													if (entry) inspect(entry);
													else compare(undefined);
												}}
											>
												<option value="">{t.none}</option>
												{entries.map((row) => (
													<option key={row.id} value={row.id}>
														{row.label} · {date(row)} · {row.digest.slice(0, 8)}
													</option>
												))}
											</select>
										</label>
									)}
									{base && (
										<>
											<strong>
												<bdi>{base.source.label}</bdi> → <bdi>{saved?.label ?? t.current}</bdi>
											</strong>
											<FileList key={base.source.id} files={page.files} before={base.files} />
										</>
									)}
									{base ? (
										<details className={s.manifest}>
											<summary>
												{t.allFiles} · {page.files.length}
											</summary>
											<FileList files={page.files} />
										</details>
									) : (
										<FileList files={page.files} />
									)}
								</>
							)}
						</>
					)}
				</div>
				{page && (
					<div className={s.footer}>
						{page.kind === "confirm" ? (
							<>
								<p className={s.error}>{t.consequence}</p>
								<Stack key="confirm" direction="row" gap="small" wrap="wrap" className={studio.reviewButtons}>
									<Button
										type="button"
										hierarchy="secondary"
										disabled={busy}
										data-testid="versions-cancel"
										onClick={() => move({ ...page, kind: "detail" })}
									>
										{t.cancel}
									</Button>
									<Button
										type="button"
										hierarchy="primary"
										semantic="negative"
										disabled={busy}
										pending={writing}
										data-testid="versions-confirm-remove"
										onClick={remove}
									>
										{t.delete}
									</Button>
								</Stack>
							</>
						) : page.kind === "review" ? (
							<Approval busy={busy} saving={writing} save={save} />
						) : (
							<>
								{!page.problem && <p className={s.note}>{t.restore}</p>}
								<Stack key="detail" direction="row" gap="small" wrap="wrap" className={studio.reviewButtons}>
									<Button
										type="button"
										hierarchy="tertiary"
										semantic="negative"
										disabled={busy}
										data-testid="versions-remove"
										onClick={() => move({ ...page, kind: "confirm" })}
									>
										{t.remove}
									</Button>
									{!page.problem && (
										<Button
											type="button"
											hierarchy="secondary"
											disabled={busy}
											pending={pending === "download"}
											data-testid="versions-download"
											onClick={fetchZip}
										>
											{t.download}
										</Button>
									)}
								</Stack>
							</>
						)}
					</div>
				)}
			</div>
		</dialog>
	);
}

function Trigger(props: Props) {
	const t = versionCopy[useLanguage()];
	const [open, setOpen] = useState(false);
	const trigger = {
		type: "button",
		"data-testid": "versions-open",
		"aria-label": t.open,
		"aria-haspopup": "dialog",
		title: t.open,
		density: "compact",
		disabled: props.locked,
		onKeyDownCapture: freshPress,
		onClick: () => setOpen(true),
	} as const;
	return (
		<>
			{props.folder !== undefined ? (
				<IconButton {...trigger} hierarchy="tertiary">
					<HistoryIcon />
				</IconButton>
			) : (
				<Button {...trigger} hierarchy="secondary" iconStart={<HistoryIcon />}>
					{t.open}
				</Button>
			)}
			{open && <VersionDialog {...props} hide={() => setOpen(false)} />}
		</>
	);
}

export function VersionPanel(props: Props) {
	return <Trigger key={JSON.stringify([props.folder, props.scene, !!props.locked])} {...props} />;
}
