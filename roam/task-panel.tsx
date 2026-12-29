import { Button, Checkbox, SelectionControlAndLabel } from "@earendil-works/elanor-react";
import { useLayoutEffect, useRef, useState } from "react";
import { evidenceCopy } from "./evidence-copy.ts";
import { useLanguage } from "./locale.tsx";
import { taskCopy } from "./task-copy.ts";
import s from "./task-panel.module.css";
import type { TaskRun } from "./task-run.ts";

function clock(seconds: number) {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type TaskProps = {
	task: TaskRun;
	testing: boolean;
	elapsed: number;
	remaining: number;
	blocked?: "unknown" | "expired" | "tests" | "busy" | "limit";
	pending: boolean;
	renew: () => void;
};

function Progress({
	task,
	testing,
	elapsed,
	remaining,
}: Pick<TaskProps, "task" | "testing" | "elapsed" | "remaining">) {
	const lang = useLanguage();
	const t = taskCopy[lang];
	const test = evidenceCopy[lang];
	const events = testing ? task.events : task.events.filter((event) => event.kind !== "test");
	return (
		<div className={s.progress} data-selectable="">
			<strong>{t.time(clock(elapsed), clock(remaining))}</strong>
			<div data-testid="task-revision">
				{t.draft} · <code>{task.revision.slice(0, 8)}</code>
			</div>
			<div data-testid="task-changed">
				{t.changed} ({task.changed.length})
				{task.changed.length > 0 && (
					<ul>
						{task.changed.map((key) => (
							<li key={key}>
								<bdi>{key}</bdi>
							</li>
						))}
					</ul>
				)}
			</div>
			{!testing && task.runs > 0 && <small>{t.cleared}</small>}
			{events.length > 0 && (
				<>
					<strong>{t.recent}</strong>
					<ol data-testid="task-timeline" aria-label={t.recent}>
						{events.map((event, index) => {
							const current = task.revision === event.revision;
							return (
								<li
									key={`${event.revision}:${events.length - index}`}
									data-kind={event.kind}
									data-current={current}
								>
									<span>{clock(event.elapsed)}</span>
									<div>
										{event.kind === "test" ? (
											<>
												{test.playtest} · {test.titles[event.state]} · <bdi>{event.scene}</bdi>
											</>
										) : event.kind === "edit" ? (
											<>
												{t.edit} · <bdi>{event.key}</bdi>
											</>
										) : (
											t[event.kind]
										)}
										<small>
											{event.kind === "test" && `${current ? t.draft : t.previous} · `}
											{test.revision(event.revision.slice(0, 8))}
										</small>
									</div>
								</li>
							);
						})}
					</ol>
				</>
			)}
		</div>
	);
}

export function TaskPanel({ task, testing, elapsed, remaining, blocked, pending, renew }: TaskProps) {
	const t = taskCopy[useLanguage()];
	const details = useRef<HTMLDetailsElement>(null);
	const [open, expand] = useState(false);
	// Consent belongs to exactly one private read, not just a revision.
	const [accepted, agree] = useState<TaskRun>();
	const disabled = !open || !!blocked || pending;
	const checked = !disabled && accepted === task;
	useLayoutEffect(() => {
		if (disabled || accepted !== task) agree(undefined);
	}, [disabled, accepted, task]);
	return (
		<details
			ref={details}
			className={s.panel}
			data-testid="task-details"
			onToggle={(event) => {
				// Browsers may coalesce a rapid collapse and reopen into one toggle.
				agree(undefined);
				expand(event.currentTarget.open);
			}}
		>
			<summary
				data-testid="task-summary"
				data-edits={task.edits}
				data-runs={task.runs}
				data-renewals={task.renewals}
			>
				{t.title} · <span aria-live="polite">{t.counts(task.edits, task.runs, task.renewals)}</span>
			</summary>
			{blocked !== "unknown" && <Progress task={task} testing={testing} elapsed={elapsed} remaining={remaining} />}
			<div className={s.permission} key={task.window}>
				<div data-selectable="">{t.scope}</div>
				{blocked && !pending && <strong>{t[blocked]}</strong>}
				<SelectionControlAndLabel
					control={
						<Checkbox.Root
							data-testid="task-consent"
							checked={checked}
							disabled={disabled}
							onCheckedChange={(value) => agree(value && !disabled ? task : undefined)}
						>
							<Checkbox.Indicator />
						</Checkbox.Root>
					}
				>
					{t.consent}
				</SelectionControlAndLabel>
				<Button
					data-testid="task-renew"
					density="compact"
					hierarchy="secondary"
					pending={pending}
					disabled={!checked}
					onClick={() => {
						if (!checked || !details.current?.open) return;
						agree(undefined);
						renew();
					}}
				>
					{t.confirm}
				</Button>
			</div>
		</details>
	);
}
