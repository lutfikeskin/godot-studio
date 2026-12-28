import { Button, Checkbox, IconButton, SelectionControlAndLabel, Stack } from "@earendil-works/elanor-react";
import { CloseIcon, OpenInNewIcon } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, memo, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { useLanguage } from "./locale.tsx";
import type { DiskIssue, DiskReview, NativeProps } from "./native.ts";
import { nativeCopy } from "./native-copy.ts";
import s from "./native-panel.module.css";
import studio from "./studio.module.css";

type Action = "launch" | "reload";
type Page =
	| { kind: "checking" | "sent" }
	| { kind: "error"; issue: DiskIssue | "editor" }
	| { kind: "review"; review: DiskReview; action?: Action; pending?: boolean };

function preventRepeat(e: KeyboardEvent<HTMLElement>) {
	if (e.repeat && (e.key === "Enter" || e.key === " ")) {
		e.preventDefault();
		e.stopPropagation();
	}
}

function different(review: DiskReview) {
	return review.indexChanged || review.changes.length > 0;
}

const Comparison = memo(function Comparison({
	review,
	folder,
	notify,
}: {
	review: DiskReview;
	folder: string;
	notify: boolean;
}) {
	const t = nativeCopy[useLanguage()];
	const path = `${folder}${/^[a-z]:\\/i.test(folder) ? "\\" : "/"}project.godot`;
	return (
		<>
			<div className={s.group} data-testid="native-diff">
				<strong className={notify ? s.status : undefined} data-testid={notify ? "native-notice" : undefined}>
					{different(review) ? t.different : t.same}
				</strong>
				<small>{t.scope}</small>
				{different(review) && (
					<ul className={s.files} data-selectable="">
						{review.indexChanged && <li>{t.index}</li>}
						{review.changes.map(({ key, kind }) => (
							<li key={key} data-change={kind}>
								<strong>{t[kind]}</strong> <bdi dir="ltr">{key}</bdi>
							</li>
						))}
					</ul>
				)}
			</div>
			{review.editor === "off" && (
				<div className={`${s.note} ${s.group}`} data-selectable="" data-testid="native-off">
					<p>{t.off}</p>
					<bdi dir="ltr" data-testid="native-project">
						{path}
					</bdi>
					<small>{t.setup}</small>
				</div>
			)}
			{review.editor === "running" && (
				<p className={s.note} data-testid="native-running">
					{t.running}
				</p>
			)}
		</>
	);
});

// The parent mounts this only in Inspect, keyed by the current preview run.
export function NativePanel({ api, folder, scene, run, locked, reload }: NativeProps) {
	const lang = useLanguage();
	const t = nativeCopy[lang];
	const trigger = useRef<HTMLButtonElement>(null);
	const dialog = useRef<HTMLDialogElement>(null);
	const close = useRef<HTMLButtonElement>(null);
	const body = useRef<HTMLDivElement>(null);
	const warning = useId();
	const [watch, setWatch] = useState(false);
	const [notice, setNotice] = useState<"different" | "problem">();
	const [page, show] = useState<Page>();
	const sequence = useRef(0);
	const ticket = useRef<{ until: number; release: (spent: boolean) => void } | null>(null);
	const ready = page?.kind === "review" ? page : undefined;
	const action = ready?.action;
	const busy = !!ready?.pending || page?.kind === "checking";
	const open = !!page;

	function reset(spent = false) {
		ticket.current?.release(spent);
		ticket.current = null;
		return ++sequence.current;
	}
	function move(next: Page) {
		close.current?.focus({ preventScroll: true });
		if (dialog.current) dialog.current.scrollTop = 0;
		if (body.current) body.current.scrollTop = 0;
		show(next);
	}
	function dismiss() {
		reset();
		dialog.current?.close();
		show(undefined);
		trigger.current?.focus({ preventScroll: true });
	}
	function fail(issue: DiskIssue | "editor", changed = false) {
		reset();
		setNotice(changed ? "different" : "problem");
		move({ kind: "error", issue });
	}

	// Only explicit open and Check again prepare a one-use ticket. A late
	// reply after dismissal, replacement or unmount must also be discarded.
	async function reviewDisk() {
		if (locked || busy) return;
		const id = reset();
		move({ kind: "checking" });
		const until = Date.now() + 180_000;
		try {
			const { review, issue } = await api.review(run);
			const discard = () => review && void api.discard(review.ticket).catch(() => {});
			if (id !== sequence.current || issue || !review?.ticket) {
				if (review?.ticket) discard();
				if (id === sequence.current) fail(issue ?? "failed");
				return;
			}
			const timer = window.setTimeout(() => fail("expired"), until - Date.now());
			ticket.current = {
				until,
				release(spent) {
					window.clearTimeout(timer);
					if (!spent) discard();
				},
			};
			setNotice(different(review) ? "different" : undefined);
			show({ kind: "review", review });
		} catch {
			if (id === sequence.current) fail("failed");
		}
	}
	async function confirm() {
		if (!dialog.current?.open || locked || busy || !ready || !action || !ticket.current) return;
		if (Date.now() >= ticket.current.until) return fail("expired");
		const { review } = ready;
		if (action === "launch" ? review.editor !== "available" : !different(review)) return;
		const id = reset(true);
		move({ ...ready, pending: true });
		try {
			if (action === "launch") {
				const { started, issue } = await api.launch(review.ticket);
				if (id !== sequence.current) return;
				if (issue || !started) return fail(issue === "unavailable" ? "editor" : (issue ?? "failed"));
				move({ kind: "sent" });
			} else {
				const issue = await reload(review.ticket);
				if (id !== sequence.current) return;
				if (issue) return fail(issue);
				dismiss();
			}
		} catch {
			if (id === sequence.current) fail("failed");
		}
	}

	const invalidate = useEffectEvent(reset);
	const hide = useEffectEvent(dismiss);
	useLayoutEffect(
		() => () => {
			invalidate();
		},
		[],
	);
	useLayoutEffect(() => {
		if (!open) return;
		if (locked && !ready?.pending) hide();
		else if (!dialog.current?.open) dialog.current?.showModal();
	}, [open, locked, ready?.pending]);

	// Focus checks are advisory. Never prepare, launch or replace a preview
	// on focus. A newer check or explicit review supersedes pending results.
	const check = useEffectEvent(() => api.check(run));
	const report = useEffectEvent(({ issue, changed }: { issue?: DiskIssue; changed?: boolean }) => {
		if (ready && issue) return fail(issue);
		if (ready && different(ready.review) !== !!changed) return fail("stale", changed);
		setNotice(issue ? "problem" : changed ? "different" : undefined);
	});
	useLayoutEffect(() => {
		if (!watch || locked || busy) return;
		let latest = 0;
		let timer: number;
		function focus() {
			const id = ++latest;
			window.clearTimeout(timer);
			timer = window.setTimeout(async () => {
				try {
					const result = await check();
					if (id === latest) report(result);
				} catch {
					if (id === latest) report({ issue: "failed" });
				}
			}, 350);
		}
		window.addEventListener("focus", focus);
		return () => {
			latest++;
			window.clearTimeout(timer);
			window.removeEventListener("focus", focus);
		};
	}, [watch, locked, busy]);

	const status = watch && notice && t[notice];
	const label = status ? `${t.open} · ${status}` : t.open;
	const title = action ? t[action] : t.open;
	const canLaunch = ready?.review.editor === "available";
	const canReload = ready && different(ready.review);
	return (
		<>
			<IconButton
				ref={trigger}
				type="button"
				hierarchy="tertiary"
				density="compact"
				data-testid="native-open"
				className={s.trigger}
				aria-label={label}
				aria-haspopup="dialog"
				title={label}
				disabled={locked}
				onKeyDownCapture={preventRepeat}
				onClick={(e) => {
					if (!open && e.detail <= 1) void reviewDisk();
				}}
			>
				<OpenInNewIcon />
				{status && <span className={`${studio.dot} ${s.dot}`} data-testid="native-dot" aria-hidden="true" />}
			</IconButton>
			<output className={studio.srOnly}>{status}</output>
			{page && (
				<dialog
					ref={dialog}
					lang={lang}
					dir="ltr"
					data-testid="native-dialog"
					className={`${studio.reviewDialog} ${s.dialog}`}
					aria-label={title}
					onClose={(e) => {
						if (e.currentTarget === dialog.current && !e.currentTarget.open) dismiss();
					}}
					onCancel={(e) => {
						e.preventDefault();
						if (!ready?.pending) dismiss();
					}}
					onKeyDownCapture={(e) => {
						preventRepeat(e);
						if (e.key === "Escape" && !e.nativeEvent.isComposing) {
							e.preventDefault();
							e.stopPropagation();
							if (!ready?.pending) dismiss();
						}
					}}
					onClickCapture={(e) => {
						if (e.detail > 1 && e.target instanceof Element && e.target.closest("button")) {
							e.preventDefault();
							e.stopPropagation();
						}
					}}
				>
					<Stack direction="row" gap="small" align="center" className={`${studio.reviewTitle} ${s.head}`}>
						<strong>{title}</strong>
						<IconButton
							ref={close}
							type="button"
							data-testid="native-close"
							aria-label={t.close}
							title={t.close}
							disabled={ready?.pending}
							focusableWhenDisabled={ready?.pending}
							onClick={dismiss}
						>
							<CloseIcon />
						</IconButton>
					</Stack>
					<div ref={body} className={s.body}>
						<div className={s.group} data-selectable="">
							<div>
								{t.folder}:{" "}
								<bdi dir="ltr" data-testid="native-folder">
									{folder}
								</bdi>
							</div>
							<div>
								{t.scene}: <bdi dir="ltr">{scene}</bdi>
							</div>
						</div>
						{status && (!ready || action) && (
							<strong className={s.status} data-testid="native-notice">
								{status}
							</strong>
						)}
						{action ? (
							<div id={warning} className={`${s.note} ${s.group}`} role="alert">
								<p>{t.warning[action]}</p>
								<p>{t.save}</p>
							</div>
						) : (
							<>
								{page.kind === "checking" && <output>{t.checking}</output>}
								{page.kind === "sent" && <output>{t.sent}</output>}
								{page.kind === "error" && (
									<p className={`${s.note} ${s.error}`} role="alert" data-testid="native-error">
										{Object.hasOwn(t.issues, page.issue) ? t.issues[page.issue] : t.issues.failed}
									</p>
								)}
								{ready && <Comparison review={ready.review} folder={folder} notify={!!status} />}
								<div className={s.group}>
									<small>{t.save}</small>
									<SelectionControlAndLabel
										control={
											<Checkbox.Root data-testid="native-watch" checked={watch} onCheckedChange={setWatch}>
												<Checkbox.Indicator />
											</Checkbox.Root>
										}
									>
										{t.watch}
									</SelectionControlAndLabel>
								</div>
							</>
						)}
					</div>
					<div className={s.footer} key={action ?? "review"}>
						{!action && (canLaunch || canReload || page.kind === "sent") && <small>{t.valid}</small>}
						{action && ready ? (
							<Stack direction="row" gap="small" wrap="wrap" className={studio.reviewButtons}>
								<Button
									type="button"
									hierarchy="secondary"
									data-testid="native-cancel"
									disabled={busy}
									onClick={() => move({ kind: "review", review: ready.review })}
								>
									{t.cancel}
								</Button>
								<Button
									type="button"
									hierarchy="primary"
									semantic={action === "reload" ? "negative" : "neutral"}
									data-testid={`native-confirm-${action}`}
									aria-describedby={warning}
									disabled={busy || locked}
									pending={busy}
									onClick={(e) => {
										if (e.isTrusted) void confirm();
									}}
								>
									{t[action]}
								</Button>
							</Stack>
						) : (
							<Stack direction="row" gap="small" wrap="wrap" className={studio.reviewButtons}>
								<Button
									type="button"
									hierarchy="secondary"
									density="compact"
									data-testid="native-check"
									pending={busy}
									disabled={busy || locked}
									onClick={reviewDisk}
								>
									{t.check}
								</Button>
								{ready && canReload && (
									<Button
										type="button"
										hierarchy={canLaunch ? "secondary" : "primary"}
										density="compact"
										data-testid="native-reload"
										onClick={() => move({ ...ready, action: "reload" })}
									>
										{t.reload}…
									</Button>
								)}
								{ready && canLaunch && (
									<Button
										type="button"
										hierarchy="primary"
										density="compact"
										data-testid="native-launch"
										onClick={() => move({ ...ready, action: "launch" })}
									>
										{t.launch}…
									</Button>
								)}
							</Stack>
						)}
					</div>
				</dialog>
			)}
		</>
	);
}
