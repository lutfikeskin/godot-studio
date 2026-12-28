import { Button, Checkbox, IconButton, SelectionControlAndLabel, Stack } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { CloseIcon, ErrorLine, useAction, useHeld, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FrameKind, type Manifest, ProjectScope, type ReviewStatus } from "./frame-access.ts";
import { localizeIssue } from "./issues.ts";
import { useLanguage } from "./locale.tsx";
import { permissionCopy } from "./permission-copy.ts";
import { closeOnPendingEscape, requireNewPress } from "./review-view.tsx";
import s from "./studio.module.css";
import { deliver, type Testing } from "./trial.ts";
import { Evidence, TrialRunner } from "./trial-view.tsx";

type Task = "preview" | "enable" | "testing" | "visuals" | "stop" | "peek" | "zip";
const FILTER = { kind: FrameKind } as const;
const READ = [] as const;
function download(encoded: string) {
	const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
	const link = document.createElement("a");
	const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
	link.href = url;
	link.download = "godot-project.zip";
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function pathList(keys: string[]) {
	return (
		<ul data-selectable="">
			{keys.map((key) => (
				<li key={key}>{key}</li>
			))}
		</ul>
	);
}
export function ProjectPanel({
	session,
	at,
	run,
	insert,
	ready,
	status,
	destination,
}: {
	session: SessionId;
	at: Location;
	run: string;
	insert: (text: string) => boolean;
	status?: ReviewStatus;
	ready: boolean;
	destination: string;
}) {
	const lang = useLanguage();
	const { close, project: t } = permissionCopy[lang];
	const [view] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"));
	const remote = useHeld(ProjectScope, { session, view }, ["trial"] as const);
	const held = remote.kind === "ready" ? remote.held : undefined;
	const action = useAction(held);
	const tests: Testing = held?.data.trial
		? JSON.parse(held.data.trial)
		: { enabled: false, remaining: 0, visuals: false };
	const job = tests.latest;
	const workspace = useWorkspace(session, READ);
	const target = workspace.kind === "ready" ? workspace.held : undefined;
	const create = useAction(target);
	const list = useThings(session, FILTER);
	const marker = list.kind === "ready" ? list.rows.find((r) => r.from === null && !r.hidden) : undefined;
	const [manifest, show] = useState<Manifest>();
	const [active, set] = useState<{ grant: string; until: number }>();
	const [now, tick] = useState(Date.now);
	const [pending, lock] = useState<Task>();
	const busy = !!pending;
	const [message, say] = useState<keyof typeof t.notices | { issue: string }>();
	const [file, select] = useState<{ key: string; text: string; uses: string[]; usedBy: string[] }>();
	const [consent, agree] = useState(false);
	const [pngConsent, agreePng] = useState(false);
	const [wavConsent, agreeWav] = useState(false);
	const [objConsent, agreeObj] = useState(false);
	const hasPng = !!manifest?.pngs?.length;
	const hasWav = !!manifest?.wavs?.length;
	const hasObj = !!manifest?.objs?.length;
	const hasMedia = hasPng || hasWav || hasObj;
	const needsConsent = (hasPng && !pngConsent) || (hasWav && !wavConsent) || (hasObj && !objConsent);
	const dialog = useRef<HTMLDialogElement>(null);
	const sharing = active && status?.project === active.grant;
	// Pi caches idle held references. Close this specific ticket explicitly
	// on leaving Inspect, changing session or removing the project panel.
	const leave = useRef<(() => void) | undefined>(undefined);
	const transfer = useRef<AbortController | undefined>(undefined);
	useLayoutEffect(
		() => () => {
			transfer.current?.abort();
			leave.current?.();
		},
		[],
	);
	const jobId = job?.id;
	const canSend = Boolean(sharing && tests.enabled && (!job?.frames || tests.visuals) && jobId);
	useLayoutEffect(() => {
		if (!canSend || !jobId) return;
		const controller = new AbortController();
		transfer.current = controller;
		return () => controller.abort();
	}, [jobId, canSend]);
	useEffect(() => {
		if (!sharing) return;
		const timer = setInterval(() => tick(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [sharing]);
	const seconds = active ? Math.max(0, Math.ceil((active.until - now) / 1000)) : 0;
	async function runTask(name: Task, task: () => Promise<void>) {
		if (busy) return;
		lock(name);
		say(undefined);
		try {
			await task();
		} catch {
			say("unverified");
		} finally {
			lock(undefined);
		}
	}
	function open() {
		dialog.current?.showModal();
		say(undefined);
		agreePng(false);
		agreeWav(false);
		agreeObj(false);
		if (!held || sharing) return;
		agree(false);
		set(undefined);
		show(undefined);
		select(undefined);
		void runTask("preview", async () => {
			const reply = await action.overlap((c) => held.plain.preview({ run, at }, c));
			if (reply.kind !== "done") throw Error();
			if (!reply.value.manifest) {
				say(reply.value.error ? { issue: reply.value.error } : "preview");
				return;
			}
			const ticket = reply.value.manifest.ticket;
			leave.current = () => {
				void action.overlap((c) => held.plain.close({ ticket }, c));
			};
			show(reply.value.manifest);
		});
	}
	function enable() {
		if (!held || !manifest || !consent || list.kind !== "ready") return;
		void runTask("enable", async () => {
			let thing = marker?.thing;
			if (!thing) {
				const api = target?.can.make;
				if (!api) throw Error();
				const made = await create.overlap((c) =>
					api.makeThing({ kind: FrameKind.name, name: "Godot Studio", input: {} }, c),
				);
				if (made.kind !== "done") throw Error();
				thing = made.value.thing;
			}
			const input = { ticket: manifest.ticket, thing };
			const res = await action.overlap((c) => held.plain.allow(input, c));
			if (res.kind !== "done" || !res.value.grant) throw Error();
			tick(Date.now());
			set({ grant: res.value.grant, until: Date.now() + res.value.seconds * 1000 });
			agree(false);
		});
	}
	function testCheckbox(label: string, checked: boolean, onCheckedChange: (checked: boolean) => void) {
		if (tests.enabled) return null;
		return (
			<SelectionControlAndLabel
				control={
					<Checkbox.Root checked={checked} disabled={busy || !!status?.pending} onCheckedChange={onCheckedChange}>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{label}
			</SelectionControlAndLabel>
		);
	}
	function testPermission(enable: boolean) {
		if (!enable) transfer.current?.abort();
		if (!held || !manifest || (enable && needsConsent)) return;
		const input = {
			ticket: manifest.ticket,
			enable,
			...(enable && hasPng ? { allowPng: pngConsent } : {}),
			...(enable && hasWav ? { allowWav: wavConsent } : {}),
			...(enable && hasObj ? { allowObj: objConsent } : {}),
		};
		agreePng(false);
		agreeWav(false);
		agreeObj(false);
		void runTask("testing", async () => {
			const reply = await action.overlap((c) => held.plain.testing(input, c));
			if (reply.kind !== "done" || !reply.value) throw Error();
		});
	}
	function visualPermission(enable: boolean) {
		if (!enable && job?.frames) transfer.current?.abort();
		if (!held || !manifest) return;
		void runTask("visuals", async () => {
			const reply = await action.overlap((c) => held.plain.visuals({ ticket: manifest.ticket, enable }, c));
			if (reply.kind !== "done" || !reply.value) throw Error();
		});
	}
	async function loadPicture(id: string, index: number) {
		if (!held || !manifest || !tests.visuals || !sharing) return;
		const reply = await action.overlap((c) => held.plain.picture({ ticket: manifest.ticket, id, index }, c));
		if (reply.kind === "done") return reply.value;
	}
	function stop() {
		if (!held || !manifest) return;
		transfer.current?.abort();
		void runTask("stop", async () => {
			const result = await action.overlap((c) => held.plain.close({ ticket: manifest.ticket }, c));
			if (result.kind !== "done" || !result.value) throw Error();
			set(undefined);
			show(undefined);
			select(undefined);
			dialog.current?.close();
		});
	}
	function peek(key: string) {
		if (!held || !manifest) return;
		void runTask("peek", async () => {
			const result = await action.overlap((c) => held.plain.peek({ ticket: manifest.ticket, key }, c));
			if (result.kind !== "done" || result.value.text === undefined) throw Error();
			select({ key, text: result.value.text, uses: result.value.uses ?? [], usedBy: result.value.usedBy ?? [] });
		});
	}
	function zip() {
		if (!held || !manifest) return;
		void runTask("zip", async () => {
			const result = await action.overlap((c) => held.plain.download({ ticket: manifest.ticket }, c));
			if (result.kind !== "done") throw Error();
			if (result.value.zip) download(result.value.zip);
			else say(result.value.error ? { issue: result.value.error } : "archive");
		});
	}
	return (
		<div className={s.reviewBar} data-project-access="" onKeyDownCapture={requireNewPress}>
			<strong>
				{sharing
					? `${t.access} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
					: t.resources}
			</strong>
			<Button
				density="compact"
				hierarchy="tertiary"
				aria-haspopup="dialog"
				disabled={!held || busy}
				focusableWhenDisabled={busy}
				pending={pending === "preview"}
				onClick={open}
			>
				{sharing ? t.manage : t.inspect}
			</Button>
			{sharing && tests.enabled && manifest && held && (
				<div className={s.testStrip}>
					<Stack className={s.shareHead} direction="row" align="center" gap="xSmall" wrap="wrap">
						<span>{t.remaining(tests.remaining)}</span>
						{tests.visuals && (
							<Button
								density="compact"
								hierarchy="tertiary"
								disabled={busy}
								pending={pending === "visuals"}
								onClick={() => visualPermission(false)}
							>
								{t.disableImages}
							</Button>
						)}
						<Button
							density="compact"
							hierarchy="tertiary"
							disabled={busy}
							pending={pending === "testing"}
							onClick={() => testPermission(false)}
						>
							{t.disableTests}
						</Button>
					</Stack>
					{job && (
						<>
							{(job.state === "queued" || job.state === "running") && (
								<TrialRunner
									key={`runner:${job.id}`}
									job={job}
									viewport={manifest.viewport}
									begin={async () => {
										const reply = await action.overlap((c) =>
											held.plain.begin({ ticket: manifest.ticket, id: job.id }, c),
										);
										if (reply.kind === "done") return reply.value.frame;
									}}
									complete={async (token, observations, error, captures) => {
										const signal = transfer.current?.signal;
										if (!signal) return;
										await deliver(
											signal,
											captures ?? [],
											async (capture) => {
												const sent = await action.overlap((c) =>
													held.plain.upload({ ticket: manifest.ticket, id: job.id, token, capture }, c),
												);
												if (sent.kind !== "done" || !sent.value) throw Error();
											},
											async () => {
												const reply = await action.overlap((c) =>
													held.plain.finishTest(
														{
															ticket: manifest.ticket,
															id: job.id,
															token,
															observations,
															error,
														},
														c,
													),
												);
												if (reply.kind !== "done" || !reply.value) throw Error();
											},
										);
									}}
								/>
							)}
							<Evidence
								key={job.id}
								test={job}
								previous={tests.stale}
								load={tests.visuals ? loadPicture : undefined}
							/>
							{tests.history?.map((previous) => (
								<Evidence
									key={previous.id}
									test={previous}
									previous
									load={tests.visuals ? loadPicture : undefined}
								/>
							))}
						</>
					)}
				</div>
			)}
			<dialog ref={dialog} aria-label={t.resources} className={s.reviewDialog} onKeyDown={closeOnPendingEscape}>
				<Stack className={s.reviewTitle} direction="row" gap="small" align="center">
					<strong>{sharing ? t.shared : t.preview}</strong>
					<IconButton aria-label={close} title={close} onClick={() => dialog.current?.close()}>
						<CloseIcon />
					</IconButton>
				</Stack>
				<small data-selectable="">
					{at.folder} · {destination}
				</small>
				{manifest && (
					<>
						<strong data-selectable="">
							{t.inventory(
								manifest.rows.length,
								manifest.viewport.width,
								manifest.viewport.height,
								manifest.main,
							)}
						</strong>
						{manifest.pngs && (
							<details data-testid="project-pngs">
								<summary>{t.pngs(manifest.pngs.length)}</summary>
								{pathList(manifest.pngs)}
							</details>
						)}
						{manifest.wavs && (
							<details data-testid="project-wavs">
								<summary>{t.wavs(manifest.wavs.length)}</summary>
								{pathList(manifest.wavs)}
							</details>
						)}
						{manifest.objs && (
							<details data-testid="project-objs">
								<summary>{t.objs(manifest.objs.length)}</summary>
								{pathList(manifest.objs)}
							</details>
						)}
						<div className={s.sourceGrid}>
							<div className={s.inventory}>
								{manifest.rows.map((row) => (
									<button
										type="button"
										key={row.key}
										aria-pressed={file?.key === row.key}
										disabled={busy}
										onClick={() => peek(row.key)}
									>
										{row.key}
										<small>
											{row.bytes} B · {row.editable ? t.editable : t.readOnly}
										</small>
									</button>
								))}
							</div>
							<pre data-selectable="" data-testid="project-source" data-empty={!file}>
								{file?.text ?? t.selectFile}
							</pre>
						</div>
						{file && (
							<div className={s.fileTabs} data-testid="project-edges">
								<small data-selectable="">{file.key}</small>
								{file.uses.map((key) => (
									<button key={`out:${key}`} type="button" disabled={busy} onClick={() => peek(key)}>
										{t.uses} · {key}
									</button>
								))}
								{file.usedBy.map((key) => (
									<button key={`in:${key}`} type="button" disabled={busy} onClick={() => peek(key)}>
										{t.usedBy} · {key}
									</button>
								))}
							</div>
						)}
						{sharing ? (
							<>
								<p data-selectable="">{t.expiry}</p>
								<details className={s.testConsent}>
									<summary>{t.testing(tests.enabled)}</summary>
									<p data-selectable="">{t.testTerms}</p>
									{hasPng && (
										<div data-testid="png-test-consent">
											<p data-selectable="">{t.pngTests}</p>
											{testCheckbox(t.pngTestConsent, pngConsent, agreePng)}
										</div>
									)}
									{hasWav && (
										<div data-testid="wav-test-consent">
											<p data-selectable="">{t.wavTests}</p>
											{testCheckbox(t.wavTestConsent, wavConsent, agreeWav)}
										</div>
									)}
									{hasObj && (
										<div data-testid="obj-test-consent">
											<p data-selectable="">{t.objTests}</p>
											{testCheckbox(t.objTestConsent, objConsent, agreeObj)}
										</div>
									)}
									{tests.enabled ? (
										<Button
											density="compact"
											hierarchy="secondary"
											disabled={busy}
											pending={pending === "testing"}
											onClick={() => testPermission(false)}
										>
											{t.revokeTests}
										</Button>
									) : (
										<Button
											density="compact"
											hierarchy="secondary"
											pending={pending === "testing"}
											disabled={busy || !!status?.pending || needsConsent}
											onClick={() => testPermission(true)}
										>
											{t.allowTests}
										</Button>
									)}
									{tests.enabled && (
										<div data-testid="visual-consent">
											<p data-selectable="">
												<b>{t.images(tests.visuals)}</b>
											</p>
											<p data-selectable="">{t.imageTerms}</p>
											<Button
												density="compact"
												hierarchy="secondary"
												pending={pending === "visuals"}
												disabled={
													busy ||
													(!tests.visuals &&
														(!tests.remaining ||
															!!status?.pending ||
															job?.state === "running" ||
															job?.state === "queued"))
												}
												onClick={() => visualPermission(!tests.visuals)}
											>
												{tests.visuals ? t.revokeImages : t.shareImages}
											</Button>
										</div>
									)}
								</details>
								<Stack className={s.reviewButtons} direction="row" gap="small" align="center" wrap="wrap">
									<Button hierarchy="secondary" disabled={busy} pending={pending === "stop"} onClick={stop}>
										{t.revoke}
									</Button>
									<Button
										hierarchy="primary"
										disabled={busy || !ready || !!status?.pending}
										onClick={() => {
											const request =
												tests.enabled && tests.remaining ? t.testPrompt(tests.visuals) : t.prompt;
											if (insert(request)) dialog.current?.close();
											else say("unavailable");
										}}
									>
										{t.addBrief}
									</Button>
								</Stack>
							</>
						) : (
							<>
								<details>
									<summary>{t.export}</summary>
									<p data-selectable="">{t.zipContents}</p>
									{hasPng && <p data-selectable="">{t.pngZip}</p>}
									{hasWav && <p data-selectable="">{t.wavZip}</p>}
									{hasObj && <p data-selectable="">{t.objZip}</p>}
									<Button hierarchy="secondary" onClick={zip} disabled={busy} pending={pending === "zip"}>
										{t.download}
									</Button>
								</details>
								{status?.pending || status?.undo || status?.project ? (
									<small data-selectable="">{t.blocked}</small>
								) : (
									<>
										<p data-selectable="">
											{t.shareIntro} <b>{hasMedia ? t.textFiles : t.allFiles}</b> {t.shareTerms}
										</p>
										<small data-selectable="">{t.reviewTerms}</small>
										<SelectionControlAndLabel
											control={
												<Checkbox.Root checked={consent} onCheckedChange={(checked) => agree(checked)}>
													<Checkbox.Indicator />
												</Checkbox.Root>
											}
										>
											{hasMedia ? t.textConsent : t.consent}
										</SelectionControlAndLabel>
										<Button
											hierarchy="primary"
											pending={pending === "enable"}
											disabled={
												!consent ||
												!status ||
												busy ||
												list.kind !== "ready" ||
												(!marker && !target?.can.make)
											}
											onClick={enable}
										>
											{t.start}
										</Button>
									</>
								)}
							</>
						)}
					</>
				)}
				{busy && (
					<Stack direction="row" align="center" gap="xSmall" role="status">
						<WorkingMark working />
						<small>{t.preparing}</small>
					</Stack>
				)}
				{message && (
					<ErrorLine
						text={typeof message === "string" ? t.notices[message] : localizeIssue(message.issue, lang)}
					/>
				)}
			</dialog>
		</div>
	);
}
