import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { CloseIcon, ErrorLine, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { autoCopy } from "./auto-copy.ts";
import { ReviewCurrent, usePrivateSnapshot } from "./auto-state.tsx";
import { ReviewDesk, type ReviewPreview, type ReviewStatus } from "./frame-access.ts";
import { localizeIssue } from "./issues.ts";
import { useLanguage } from "./locale.tsx";
import { permissionCopy } from "./permission-copy.ts";
import { requireNewPress, useReportReview } from "./review-flow.tsx";
import s from "./studio.module.css";
import { Evidence } from "./trial-view.tsx";

const READ = ["status"] as const;
type Operation = "apply" | "reject" | "undo" | "finish";

export { requireNewPress } from "./review-flow.tsx";

// Pending Elanor buttons keep focus and prevent the default for Escape.
// Preserve native dialog dismissal while the request continues.
export function closeOnPendingEscape(event: KeyboardEvent<HTMLDialogElement>) {
	if (
		event.key === "Escape" &&
		event.defaultPrevented &&
		!event.nativeEvent.isComposing &&
		event.target instanceof HTMLButtonElement &&
		event.target.getAttribute("aria-busy") === "true"
	)
		event.currentTarget.close();
}

// Focus a simple one-line correction without hiding any other
// changes. More than one difference keeps the original full-file view.
function correction(before: string, after: string) {
	const a = before.split("\n"),
		b = after.split("\n");
	if (a.length !== b.length) return;
	const i = a.findIndex((line, n) => line !== b[n]);
	if (i < 0 || !a[i].trim() || !b[i].trim() || a.some((line, n) => n !== i && line !== b[n])) return;
	return { line: i + 1, before: a[i], after: b[i] };
}
function Diff({ edit, compact = false }: { edit: ReviewPreview; compact?: boolean }) {
	const lang = useLanguage();
	const t = permissionCopy[lang].review;
	const [key, choose] = useState("");
	if (edit.files?.length) {
		const file = edit.files.find((f) => f.key === key) ?? edit.files[0];
		const line = compact && !file.created ? correction(file.before, file.after) : undefined;
		const full = (
			<div className={s.diff} data-testid="bundle-diff" key={file.key}>
				{!file.created && (
					<pre data-selectable="" data-part="before">
						{file.before}
					</pre>
				)}
				<pre data-selectable="" data-part="after">
					{file.after}
				</pre>
			</div>
		);
		return (
			<>
				<p data-selectable="">{t.note(edit.summary)}</p>
				<strong data-selectable="">{t.fileCount(edit.files.length)}</strong>
				<div className={s.fileTabs}>
					{edit.files.map((f) => (
						<button type="button" key={f.key} aria-pressed={f === file} onClick={() => choose(f.key)}>
							{f.created ? "+" : "±"} {f.key}
						</button>
					))}
				</div>
				<small data-selectable="">
					{file.created ? t.newFile : file.base.slice(0, 12)} → {file.next.slice(0, 12)} · {file.key}
				</small>
				{line ? (
					<>
						<small>{t.line(line.line)}</small>
						<div className={s.diff} data-testid="auto-line">
							<pre data-selectable="" data-part="before">
								{line.before}
							</pre>
							<pre data-selectable="" data-part="after">
								{line.after}
							</pre>
						</div>
						<details key={file.key}>
							<summary>{autoCopy[lang].full}</summary>
							{full}
						</details>
					</>
				) : (
					full
				)}
			</>
		);
	}
	return (
		<>
			<strong data-selectable="">
				{edit.script} · {t.line(edit.line)}
			</strong>
			<div data-selectable="">{edit.node}</div>
			<p data-selectable="">{t.note(edit.summary)}</p>
			<div className={s.diff} data-testid="review-diff">
				<pre data-selectable="" data-part="before">
					{edit.before}
				</pre>
				{edit.after ? (
					<pre data-selectable="" data-part="after">
						{edit.after}
					</pre>
				) : (
					<small data-selectable="">{t.removed}</small>
				)}
			</div>
			<small data-selectable="">
				{edit.base.slice(0, 12)} → {edit.next.slice(0, 12)} · {t.otherInstances}
			</small>
		</>
	);
}

// Session lifetime differs from the share lifetime. The owner can reach
// Undo even after closing the grant, entering Play or a failed game reload.
export function ReviewBar({
	session,
	at,
	reload,
	refresh,
	children,
}: {
	session: SessionId;
	at: Location;
	reload: () => void;
	refresh?: () => Promise<void>;
	children: (status?: ReviewStatus) => ReactNode;
}) {
	const lang = useLanguage();
	const { close, review: t } = permissionCopy[lang];
	const link = useHeld(ReviewDesk, { session, machine: at.machine, folder: at.folder }, READ);
	const held = link.kind === "ready" ? link.held : undefined;
	const action = useAction(held);
	const identity = JSON.stringify([session, at.machine, at.folder]);
	const {
		value: status,
		current,
		failed,
		retry,
		retrying,
	} = usePrivateSnapshot<ReviewStatus>(identity, held?.data.status, async () => {
		if (!held) return;
		const reply = await action.overlap((c) => held.plain.readStatus({}, c));
		if (reply.kind === "done") return reply.value;
	});
	const [message, say] = useState<keyof typeof t.notices | { issue: string }>();
	const [operation, lock] = useState<Operation>();
	const dialog = useRef<HTMLDialogElement>(null);
	const [discard, confirm] = useState<string>();
	const [opened, view] = useState<string>();
	useLayoutEffect(() => {
		if (status) return;
		confirm(undefined);
		view(undefined);
		say(undefined);
	}, [status]);
	const pending = status?.pending,
		undo = status?.undo;
	useReportReview(status, current);
	const disabled = !!operation || status?.busy || !current;
	const auto = autoCopy[lang];
	const receipt = status?.desk && undo && status.automatic?.id === undo.id ? status.automatic : undefined;
	const mode = receipt ? "Auto" : "Review";
	const active = status?.auto ? auto.active : status?.project && status.busy && !pending ? auto.writing : undefined;
	const issue = status?.desk && status.autoIssue ? localizeIssue(status.autoIssue, lang) : undefined;
	const headline = !current
		? t.checking
		: !status?.desk
			? t.limited
			: (active ??
				(status.busy
					? t.busy
					: pending
						? t.ready(pending.files?.length ?? 1)
						: undo
							? (receipt ? "Auto · " : "") + t.applied
							: t.locked));
	async function perform(op: Operation) {
		if (disabled || !held || !status?.desk) return;
		const desk = status.desk;
		lock(op);
		say(undefined);
		try {
			const result = await action.overlap(async (ctx) => {
				if (op === "apply" && pending && opened === pending.id)
					return held.plain.apply({ id: pending.id, next: pending.next }, ctx);
				if (op === "undo" && undo) return held.plain.undo({ id: undo.id, base: undo.base }, ctx);
				if (op === "reject" && pending && (await held.plain.reject({ id: pending.id }, ctx))) return "";
				if (
					op === "finish" &&
					(!undo || discard === undo.id) &&
					(await held.plain.finish({ desk, ...(undo ? { discard: undo.id } : {}) }, ctx))
				)
					return "";
				return undefined;
			});
			if (result.kind !== "done") throw Error();
			if (op === "apply" || op === "undo") void refresh?.().catch(() => {});
			if (result.value !== "") {
				say(result.value ? { issue: result.value } : "expired");
				return;
			}
			confirm(undefined);
			if (op === "undo") say("undone");
			if (op === "reject") say("rejected");
		} catch {
			say("unverified");
		} finally {
			lock(undefined);
		}
	}
	return (
		<>
			{status?.armed && (
				<div
					className={s.reviewBar}
					data-testid="review-bar"
					data-ready={!!pending && current}
					onKeyDownCapture={requireNewPress}
				>
					<strong data-testid={active ? "auto-active" : undefined} aria-live="polite">
						{headline}
					</strong>
					<Stack direction="row" gap="xSmall" align="center" wrap="wrap">
						{undo && !receipt && status.desk && (
							<Button
								density="compact"
								hierarchy="secondary"
								title={t.reloadHint}
								disabled={disabled}
								onClick={reload}
								data-testid="reload-saved"
							>
								{t.reload}
							</Button>
						)}
						<Button
							density="compact"
							data-testid={pending ? "open-proposal" : undefined}
							hierarchy={pending ? "primary" : "tertiary"}
							aria-haspopup="dialog"
							disabled={!current}
							onClick={() => {
								say(undefined);
								confirm(undefined);
								view(pending?.id);
								dialog.current?.showModal();
							}}
						>
							{pending ? t.diff : receipt ? t.receipt : undo ? t.undo : t.manage}
						</Button>
					</Stack>
					{issue && (
						<div data-testid="auto-error" data-selectable="">
							<ErrorLine text={issue} />
						</div>
					)}
					<dialog
						className={s.reviewDialog}
						ref={dialog}
						aria-label="Godot Studio Review"
						onKeyDown={closeOnPendingEscape}
					>
						<Stack className={s.reviewTitle} direction="row" gap="small" align="center">
							<strong>{active ?? `${mode} · ${pending ? t.proposal : undo ? t.written : t.guard}`}</strong>
							<IconButton aria-label={close} title={close} onClick={() => dialog.current?.close()}>
								<CloseIcon />
							</IconButton>
						</Stack>
						{status.desk ? (
							<>
								{issue && <ErrorLine text={issue} />}
								{pending ? (
									<>
										<small data-selectable="">{t.project(at.folder)}</small>
										{pending.trial ? (
											<Evidence test={JSON.parse(pending.trial)} />
										) : (
											<small data-selectable="">{t.untested}</small>
										)}
										<Diff key={pending.id} edit={pending} />
										{opened !== pending.id && <output data-selectable="">{t.changed}</output>}
										<p data-selectable="">{t.applyTerms}</p>
										<Stack className={s.reviewButtons} direction="row" gap="small" align="center" wrap="wrap">
											<Button
												hierarchy="secondary"
												disabled={disabled}
												pending={operation === "reject"}
												onClick={() => perform("reject")}
											>
												{t.reject}
											</Button>
											<Button
												hierarchy="primary"
												disabled={disabled || opened !== pending.id}
												pending={operation === "apply"}
												onClick={() => perform("apply")}
											>
												{pending.files ? t.applyCount(pending.files.length) : t.applyFile}
											</Button>
										</Stack>
									</>
								) : undo ? (
									<>
										<small data-selectable="">{t.project(at.folder)}</small>
										{receipt ? (
											<Stack data-testid="auto-receipt" align="stretch" gap="small" key={receipt.id}>
												<p data-selectable="">{auto.receipt}</p>
												{receipt.trial ? (
													<Evidence test={JSON.parse(receipt.trial)} />
												) : (
													<small>{t.untested}</small>
												)}
												<Diff edit={receipt} compact />
											</Stack>
										) : (
											<>
												<strong data-selectable="">
													{undo.script.startsWith("res://")
														? undo.script
														: localizeIssue(undo.script, lang)}
												</strong>
												<div data-selectable="">{undo.node}</div>
											</>
										)}
										<p data-selectable="">{t.undoTerms}</p>
										<Button
											hierarchy="secondary"
											disabled={disabled}
											pending={operation === "undo"}
											onClick={() => perform("undo")}
										>
											{t.undoChange}
										</Button>
									</>
								) : (
									<p data-selectable="">{t.lockTerms}</p>
								)}
								{message && (
									<output data-selectable="">
										{typeof message === "string" ? t.notices[message] : localizeIssue(message.issue, lang)}
									</output>
								)}
								{((!pending && undo) || (!pending && message)) && (
									<Button
										hierarchy={undo ? "primary" : "secondary"}
										title={t.reloadHint}
										disabled={disabled}
										onClick={() => {
											dialog.current?.close();
											reload();
										}}
									>
										{t.reopen}
									</Button>
								)}
								{!pending && (
									<>
										<hr />
										<small data-selectable="">{t.exitTerms}</small>
										{undo && discard !== undo.id ? (
											<Button hierarchy="tertiary" disabled={disabled} onClick={() => confirm(undo.id)}>
												{t.confirmExit}
											</Button>
										) : (
											<Button
												hierarchy="secondary"
												semantic={undo ? "negative" : "neutral"}
												disabled={disabled}
												pending={operation === "finish"}
												onClick={() => perform("finish")}
											>
												{undo ? t.discard : t.exit}
											</Button>
										)}
									</>
								)}
							</>
						) : (
							<p data-selectable="">{t.ownerOnly}</p>
						)}
					</dialog>
				</div>
			)}
			{failed && (
				<div className={s.reviewBar} onKeyDownCapture={requireNewPress}>
					<ErrorLine text={auto.reviewUnknown} />
					<Button
						data-testid="review-retry"
						density="compact"
						hierarchy="secondary"
						pending={retrying}
						onClick={retry}
					>
						{auto.retry}
					</Button>
				</div>
			)}
			{held && (
				<ReviewCurrent.Provider key={identity} value={current}>
					{children(status)}
				</ReviewCurrent.Provider>
			)}
		</>
	);
}
