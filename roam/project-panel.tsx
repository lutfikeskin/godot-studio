import { Button, Checkbox, IconButton, SelectionControlAndLabel, Stack } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	CloseIcon,
	ErrorLine,
	type Held,
	useAction,
	useHeld,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { autoCopy } from "./auto-copy.ts";
import { ReviewCurrent, usePrivateSnapshot } from "./auto-state.tsx";
import { FrameKind, type Manifest, ProjectScope, type ReviewStatus } from "./frame-access.ts";
import { localizeIssue } from "./issues.ts";
import { useLanguage } from "./locale.tsx";
import { permissionCopy } from "./permission-copy.ts";
import { useLocalReview } from "./review-flow.tsx";
import { closeOnPendingEscape, requireNewPress } from "./review-view.tsx";
import s from "./studio.module.css";
import { taskCopy } from "./task-copy.ts";
import { TaskPanel } from "./task-panel.tsx";
import { deliver, type Testing } from "./trial.ts";
import { Evidence, TrialRunner } from "./trial-view.tsx";

type Task = "preview" | "enable" | "testing" | "visuals" | "automation" | "peek" | "zip" | "renew";
// Durations come from the server. Anchor every countdown and consent
// check to monotonic client time, not the browser's adjustable date.
const clock = () => Math.floor(performance.now());
const windowMs = 15 * 60 * 1000;
const lifetimeMs = 3 * windowMs;
type Reduction = "testing" | "visuals" | "automation" | "stop";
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
// Keep consent local to this disclosure. A new grant, dialog or test must
// never inherit a checkmark, even if the permission request was refused.
function AutoConsent({
	folder,
	scene,
	token,
	disabled,
	pending,
	enable,
}: {
	folder: string;
	scene: string;
	token?: string;
	disabled: boolean;
	pending: boolean;
	enable: () => void;
}) {
	const lang = useLanguage();
	const t = autoCopy[lang];
	const details = useRef<HTMLDetailsElement>(null);
	const [accepted, agree] = useState<string>();
	const checked = !disabled && !!token && accepted === token;
	useLayoutEffect(() => {
		if (!checked) agree(undefined);
	}, [checked]);
	return (
		<details
			ref={details}
			className={s.testConsent}
			data-testid="auto-details"
			onToggle={(event) => {
				if (!event.currentTarget.open) agree(undefined);
			}}
		>
			<summary>{t.details}</summary>
			<p data-selectable="">
				{permissionCopy[lang].review.project(folder)}
				<br />
				{t.scene}: <bdi>{scene}</bdi>
			</p>
			<p data-selectable="">
				<strong>{t.risk}</strong>
			</p>
			<p data-selectable="">{t.scope}</p>
			<p data-selectable="">{t.gate}</p>
			<p data-selectable="">{t.limits}</p>
			{disabled && !pending && <p>{t.unavailable}</p>}
			<SelectionControlAndLabel
				control={
					<Checkbox.Root
						data-testid="auto-consent"
						checked={checked}
						disabled={disabled}
						onCheckedChange={(value) => agree(value ? token : undefined)}
					>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{t.consent}
			</SelectionControlAndLabel>
			<Stack className={s.reviewButtons} direction="row" gap="small" align="center" wrap="wrap">
				<Button
					hierarchy="tertiary"
					disabled={pending}
					onClick={() => {
						agree(undefined);
						if (details.current) {
							details.current.open = false;
							details.current.querySelector("summary")?.focus();
						}
					}}
				>
					{t.cancel}
				</Button>
				<Button
					data-testid="auto-enable"
					hierarchy="secondary"
					semantic="negative"
					disabled={disabled || !checked}
					pending={pending}
					onClick={() => {
						if (!checked || disabled || !details.current?.open) return;
						agree(undefined);
						enable();
					}}
				>
					{t.enable}
				</Button>
			</Stack>
		</details>
	);
}

type ProjectProps = {
	session: SessionId;
	at: Location;
	run: string;
	insert: (text: string) => boolean;
	status?: ReviewStatus;
	ready: boolean;
	destination: string;
};
const TRIAL = ["trial"] as const;
const noTests: Testing = { enabled: false, remaining: 0, visuals: false };

export function ProjectPanel(props: ProjectProps) {
	const [view] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"));
	const remote = useHeld(ProjectScope, { session: props.session, view }, TRIAL);
	// Drop the entire private preview (including file text) if the hold is lost.
	return remote.kind === "ready" ? <ProjectAccess {...props} held={remote.held} /> : null;
}

function ProjectAccess({
	session,
	at,
	run,
	insert,
	ready,
	status,
	destination,
	held,
}: ProjectProps & { held: Held<typeof ProjectScope, typeof TRIAL> }) {
	const lang = useLanguage();
	const { close, project: t } = permissionCopy[lang];
	const auto = autoCopy[lang];
	const action = useAction(held);
	const workspace = useWorkspace(session, READ);
	const target = workspace.kind === "ready" ? workspace.held : undefined;
	const create = useAction(target);
	const list = useThings(session, FILTER);
	const marker = list.kind === "ready" ? list.rows.find((r) => r.from === null && !r.hidden) : undefined;
	const [manifest, show] = useState<Manifest>();
	const [active, set] = useState<{ grant: string; until: number; limit: number; renewals: number }>();
	const [now, tick] = useState(clock);
	const [pending, lock] = useState<Task>();
	const [reducing, reduce] = useState<Partial<Record<Reduction, boolean>>>({});
	const [revokeFailed, warn] = useState(false);
	const busy = !!pending || Object.values(reducing).some(Boolean);
	const [message, say] = useState<keyof typeof t.notices | "automation" | "renew" | { issue: string }>();
	const [managing, manage] = useState(false);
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
	useLocalReview("project", !!sharing || (!!active && !status));
	const limited = status?.armed && !status.desk;
	const reviewCurrent = useContext(ReviewCurrent);
	const ticket = sharing ? manifest?.ticket : undefined;
	const trialTick = JSON.stringify([held.data.trial, status?.armed, status?.auto]);
	const trial = usePrivateSnapshot<Testing & { requestedAt: number }>(ticket, trialTick, async () => {
		if (!ticket) return;
		const requestedAt = clock();
		const reply = await action.overlap((c) => held.plain.readTrial({ ticket }, c));
		if (reply.kind === "done") return { ...(reply.value ? JSON.parse(reply.value) : noTests), requestedAt };
	});
	const tests = trial.value ?? noTests;
	const task = tests.task;
	const grant = status?.project;
	// Anchor server durations at request start, not receipt. Only a newer
	// confirmed renewal can move the deadline later, never an ordinary tick.
	useLayoutEffect(() => {
		if (!trial.current || !trial.value?.task || !grant) return;
		const { task, requestedAt } = trial.value;
		tick(clock());
		set((prior) => {
			if (!prior || prior.grant !== grant || task.renewals < prior.renewals) return prior;
			const limit = Math.min(prior.limit, requestedAt + task.limitMs);
			const deadline = Math.min(limit, requestedAt + Math.min(windowMs, task.remainingMs));
			const until = task.renewals > prior.renewals ? deadline : Math.min(prior.until, deadline);
			return { grant, limit, until, renewals: task.renewals };
		});
	}, [grant, trial.current, trial.value]);
	const job = tests.latest;
	const current = reviewCurrent && trial.current && !!task?.window;
	const consentWindow = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		if (!status) {
			manage(false);
			select(undefined);
			say(undefined);
		}
		if (!reviewCurrent) agree(false);
		if (!current || consentWindow.current !== task?.window) {
			consentWindow.current = task?.window;
			agreePng(false);
			agreeWav(false);
			agreeObj(false);
		}
	}, [reviewCurrent, current, status, task?.window]);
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
	// A remote write or expiry can end access with this dialog still open.
	// Never offer the just-consumed snapshot as a fresh permission preview.
	const sharedGrant = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		if (sharing) sharedGrant.current = active.grant;
		else if (status && active && active.grant === sharedGrant.current) {
			sharedGrant.current = undefined;
			dialog.current?.close();
			set(undefined);
			show(undefined);
			select(undefined);
		}
	}, [active, sharing, status]);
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
		const timer = setInterval(() => tick(clock()), 1000);
		return () => clearInterval(timer);
	}, [sharing]);
	const seconds = active ? Math.max(0, Math.floor((active.until - now) / 1000)) : 0;
	// Auto is consumed before the transaction starts. Keep revocation within
	// reach until the transaction settles, including on the last test.
	const writing = sharing && status?.busy && !status.pending;
	const armed = sharing && (status?.auto || writing);
	const canEnableAuto = !!(
		sharing &&
		current &&
		status?.armed &&
		status.desk &&
		!status.busy &&
		!status.pending &&
		!status.undo &&
		!armed &&
		!busy &&
		seconds > 0 &&
		tests.enabled &&
		tests.remaining > 0 &&
		job?.state !== "queued" &&
		job?.state !== "running"
	);
	async function runTask(name: Task, task: () => Promise<void>) {
		if (busy) return;
		lock(name);
		say(undefined);
		try {
			await task();
		} catch {
			say(name === "automation" || name === "renew" ? name : "unverified");
		} finally {
			lock(undefined);
		}
	}
	function open() {
		dialog.current?.showModal();
		manage(true);
		say(undefined);
		agreePng(false);
		agreeWav(false);
		agreeObj(false);
		if (sharing) return;
		warn(false);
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
		if (
			!reviewCurrent ||
			limited ||
			status?.pending ||
			status?.undo ||
			status?.project ||
			!manifest ||
			!consent ||
			list.kind !== "ready"
		)
			return;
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
			const start = clock();
			const res = await action.overlap((c) => held.plain.allow(input, c));
			if (res.kind !== "done" || !res.value.grant) throw Error();
			tick(clock());
			set({
				grant: res.value.grant,
				until: start + Math.min(windowMs, res.value.seconds * 1000),
				limit: start + lifetimeMs,
				renewals: 0,
			});
			agree(false);
		});
	}
	function renewalBlock() {
		if (!current || !sharing || !managing || !status?.armed || !status.desk || !task) return "unknown";
		if (!seconds || task.remainingMs <= 0) return "expired";
		if (task.limitMs <= task.remainingMs) return "limit";
		if (tests.enabled) return "tests";
		if (busy || status.busy || status.pending || status.undo || status.auto || tests.visuals) return "busy";
	}
	function renew() {
		if (!ticket || !active || !task || renewalBlock() || !dialog.current?.open || active.until <= clock()) return;
		const input = { ticket, epoch: task.epoch, revision: task.revision };
		void runTask("renew", async () => {
			const reply = await action.overlap((c) => held.plain.renew(input, c));
			if (reply.kind !== "done" || !reply.value) throw Error();
		});
	}
	function testCheckbox(label: string, checked: boolean, onCheckedChange: (checked: boolean) => void) {
		if (tests.enabled) return null;
		return (
			<SelectionControlAndLabel
				control={
					<Checkbox.Root
						checked={checked}
						disabled={!current || busy || !!status?.pending}
						onCheckedChange={onCheckedChange}
					>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{label}
			</SelectionControlAndLabel>
		);
	}
	function allowTests() {
		if (!manifest || !current || needsConsent) return;
		const input = {
			ticket: manifest.ticket,
			enable: true,
			window: task.window,
			...(hasPng ? { allowPng: pngConsent } : {}),
			...(hasWav ? { allowWav: wavConsent } : {}),
			...(hasObj ? { allowObj: objConsent } : {}),
		};
		agreePng(false);
		agreeWav(false);
		agreeObj(false);
		void runTask("testing", async () => {
			const reply = await action.overlap((c) => held.plain.testing(input, c));
			if (reply.kind !== "done" || !reply.value) throw Error();
		});
	}
	function enableAuto() {
		if (!sharing || !manifest || !canEnableAuto || !dialog.current?.open || active.until <= clock()) return;
		void runTask("automation", async () => {
			const reply = await action.overlap((c) =>
				held.plain.automation({ ticket: manifest.ticket, enable: true, window: task.window }, c),
			);
			if (reply.kind !== "done" || !reply.value) throw Error();
		});
	}
	function allowVisuals() {
		if (!manifest || !current) return;
		void runTask("visuals", async () => {
			const reply = await action.overlap((c) =>
				held.plain.visuals({ ticket: manifest.ticket, enable: true, window: task.window }, c),
			);
			if (reply.kind !== "done" || !reply.value) throw Error();
		});
	}
	async function loadPicture(id: string, index: number) {
		if (!manifest || !current || !tests.visuals || !sharing) return;
		const reply = await action.overlap((c) => held.plain.picture({ ticket: manifest.ticket, id, index }, c));
		if (reply.kind === "done") return reply.value;
	}
	// Permission reductions never queue behind a read, an approval or a
	// different reduction. Even when status is unknown these calls can only
	// narrow the original ticket, never create or extend access.
	async function revoke(kind: Reduction) {
		if (!manifest || !active || reducing[kind]) return;
		if (kind === "stop" || kind === "testing" || (kind === "visuals" && job?.frames)) transfer.current?.abort();
		const { ticket } = manifest;
		reduce((prior) => ({ ...prior, [kind]: true }));
		warn(false);
		try {
			const result = await action.overlap((c) =>
				kind === "stop" ? held.plain.close({ ticket }, c) : held.plain[kind]({ ticket, enable: false }, c),
			);
			if (result.kind !== "done" || !result.value) throw Error();
			if (kind === "stop") {
				set(undefined);
				show(undefined);
				select(undefined);
				dialog.current?.close();
			}
		} catch {
			warn(true);
		} finally {
			reduce((prior) => ({ ...prior, [kind]: false }));
		}
	}
	function peek(key: string) {
		if (!manifest) return;
		void runTask("peek", async () => {
			const result = await action.overlap((c) => held.plain.peek({ ticket: manifest.ticket, key }, c));
			if (result.kind !== "done" || result.value.text === undefined) throw Error();
			select({ key, text: result.value.text, uses: result.value.uses ?? [], usedBy: result.value.usedBy ?? [] });
		});
	}
	function zip() {
		if (!manifest) return;
		void runTask("zip", async () => {
			const result = await action.overlap((c) => held.plain.download({ ticket: manifest.ticket }, c));
			if (result.kind !== "done") throw Error();
			if (result.value.zip) download(result.value.zip);
			else say(result.value.error ? { issue: result.value.error } : "archive");
		});
	}
	const stopAuto = (armed || !status) && (
		<Button
			data-testid="auto-stop"
			density="compact"
			hierarchy="secondary"
			pending={reducing.automation}
			onClick={() => revoke("automation")}
		>
			{auto.stop}
		</Button>
	);
	const stopProject = (
		<Button hierarchy="secondary" pending={reducing.stop} onClick={() => revoke("stop")}>
			{t.revoke}
		</Button>
	);
	const stopTests = (
		<>
			{(!trial.value || tests.visuals) && (
				<Button density="compact" hierarchy="tertiary" pending={reducing.visuals} onClick={() => revoke("visuals")}>
					{t.disableImages}
				</Button>
			)}
			<Button density="compact" hierarchy="tertiary" pending={reducing.testing} onClick={() => revoke("testing")}>
				{t.disableTests}
			</Button>
		</>
	);
	const failed = active && (message === "automation" || revokeFailed) && (
		<div data-testid={status?.autoIssue ? undefined : "auto-error"}>
			<ErrorLine text={revokeFailed ? t.notices.unverified : auto.unverified} />
		</div>
	);
	if (!status)
		return active && manifest ? (
			<div className={s.reviewBar} data-project-access="" onKeyDownCapture={requireNewPress}>
				{stopAuto}
				{stopTests}
				{stopProject}
				{failed}
			</div>
		) : null;
	const unknown = trial.failed && (
		<Stack direction="row" align="center" gap="xSmall" wrap="wrap">
			<ErrorLine text={auto.trialUnknown} />
			<Button
				data-testid="trial-retry"
				density="compact"
				hierarchy="secondary"
				pending={trial.retrying}
				onClick={trial.retry}
			>
				{auto.retry}
			</Button>
			{stopTests}
		</Stack>
	);
	return (
		<div className={s.reviewBar} data-project-access="" onKeyDownCapture={requireNewPress}>
			<span data-expiring={!!sharing && seconds <= 90}>
				{sharing
					? `${seconds <= 90 ? t.ending : t.access} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
					: limited
						? t.limited
						: status?.project
							? t.elsewhere
							: reviewCurrent
								? t.off
								: t.preparing}
			</span>
			<Button
				density="compact"
				hierarchy={sharing || status?.pending || status?.undo || status?.project ? "tertiary" : "secondary"}
				aria-haspopup="dialog"
				disabled={!sharing && (!reviewCurrent || busy)}
				focusableWhenDisabled={busy}
				pending={pending === "preview"}
				onClick={open}
			>
				{sharing ? t.manage : limited ? t.resources : t.inspect}
			</Button>
			{!managing && stopAuto}
			{!managing && failed}
			{!managing && unknown}
			{sharing && tests.enabled && manifest && (
				<div className={s.testStrip}>
					<Stack className={s.shareHead} direction="row" align="center" gap="xSmall" wrap="wrap">
						<span>{t.remaining(tests.remaining)}</span>
						{stopTests}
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
			<dialog
				ref={dialog}
				aria-label={t.resources}
				className={s.reviewDialog}
				onKeyDown={closeOnPendingEscape}
				onClose={() => manage(false)}
			>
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
								{!trial.value ? (
									trial.failed ? (
										managing && unknown
									) : (
										<small>{t.preparing}</small>
									)
								) : (
									// Rotating a permission token disarms the checkboxes, not the disclosure.
									<details key={task?.renewals} className={s.testConsent}>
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
												pending={reducing.testing}
												onClick={() => revoke("testing")}
											>
												{t.revokeTests}
											</Button>
										) : (
											<Button
												density="compact"
												hierarchy="secondary"
												pending={pending === "testing"}
												disabled={!current || busy || !!status?.pending || needsConsent}
												focusableWhenDisabled={!current}
												onClick={allowTests}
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
													pending={pending === "visuals" || reducing.visuals}
													focusableWhenDisabled={!current}
													disabled={
														!tests.visuals &&
														(busy ||
															!current ||
															!tests.remaining ||
															!!status?.pending ||
															job?.state === "running" ||
															job?.state === "queued")
													}
													onClick={() => (tests.visuals ? revoke("visuals") : allowVisuals())}
												>
													{tests.visuals ? t.revokeImages : t.shareImages}
												</Button>
											</div>
										)}
									</details>
								)}
								{managing &&
									(armed ? (
										<Stack className={s.reviewButtons} direction="row" gap="small" align="center" wrap="wrap">
											<strong>{writing ? auto.writing : auto.active}</strong>
											{stopAuto}
										</Stack>
									) : (
										tests.enabled && (
											<AutoConsent
												key={`${active.grant}:${lang}:${task?.renewals}:${jobId}`}
												token={task?.window}
												folder={at.folder}
												scene={manifest.scene}
												disabled={!canEnableAuto}
												pending={pending === "automation"}
												enable={enableAuto}
											/>
										)
									))}
								{managing && failed}
								{status?.autoIssue && <ErrorLine text={localizeIssue(status.autoIssue, lang)} />}
								<Stack className={s.reviewButtons} direction="row" gap="small" align="center" wrap="wrap">
									{stopProject}
									<Button
										hierarchy="primary"
										disabled={
											busy ||
											!ready ||
											!current ||
											!!status?.pending ||
											!!writing ||
											(!!armed && (!tests.enabled || !tests.remaining))
										}
										onClick={() => {
											const request = armed
												? auto.prompt(tests.visuals)
												: tests.enabled && tests.remaining
													? t.testPrompt(tests.visuals)
													: t.prompt;
											if (insert(request)) dialog.current?.close();
											else say("unavailable");
										}}
									>
										{t.addBrief}
									</Button>
								</Stack>
								{managing && task && (
									<TaskPanel
										key={`${active.grant}:${lang}`}
										task={task}
										testing={tests.enabled}
										elapsed={Math.max(0, Math.floor((lifetimeMs - active.limit + now) / 1000))}
										remaining={seconds}
										blocked={renewalBlock()}
										pending={pending === "renew"}
										renew={renew}
									/>
								)}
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
								{limited || status?.pending || status?.undo || status?.project ? (
									<small data-selectable="">
										{limited
											? permissionCopy[lang].review.ownerOnly
											: status?.undo
												? t.saved(
														status.automatic
															? permissionCopy[lang].review.receipt
															: permissionCopy[lang].review.undo,
													)
												: t.blocked}
									</small>
								) : (
									<>
										<p data-selectable="">
											{t.shareIntro} <b>{hasMedia ? t.textFiles : t.allFiles}</b> {t.shareTerms}
										</p>
										<small data-selectable="">{t.reviewTerms}</small>
										<SelectionControlAndLabel
											control={
												<Checkbox.Root
													checked={consent}
													disabled={!reviewCurrent}
													onCheckedChange={(checked) => agree(checked)}
												>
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
												!reviewCurrent ||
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
				{message && message !== "automation" && (
					<ErrorLine
						text={
							message === "renew"
								? taskCopy[lang].unverified
								: typeof message === "string"
									? t.notices[message]
									: localizeIssue(message.issue, lang)
						}
					/>
				)}
			</dialog>
		</div>
	);
}
