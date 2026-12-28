import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { CloseIcon, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { ReviewDesk, type ReviewPreview, type ReviewStatus } from "./frame-access.ts";
import s from "./studio.module.css";
import { Evidence } from "./trial-view.tsx";

const READ = ["status"] as const;
type Operation = "apply" | "reject" | "undo" | "finish";

// An Elanor action can keep focus while pending and turn into the opposite
// action (revoke -> allow) or a confirmation. A held key is not fresh consent.
export function requireNewPress(event: KeyboardEvent<HTMLElement>) {
	if (
		event.repeat &&
		!event.nativeEvent.isComposing &&
		(event.key === "Enter" || event.key === " ") &&
		event.target instanceof HTMLButtonElement
	) {
		event.preventDefault();
		event.stopPropagation();
	}
}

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

function Diff({ edit }: { edit: ReviewPreview }) {
	const [key, choose] = useState("");
	if (edit.files?.length) {
		const file = edit.files.find((f) => f.key === key) ?? edit.files[0];
		return (
			<>
				<p data-selectable="">Agent’ın notu: {edit.summary}</p>
				<strong data-selectable="">{edit.files.length} dosya · tek işlem</strong>
				<div className={s.fileTabs}>
					{edit.files.map((f) => (
						<button type="button" key={f.key} aria-pressed={f === file} onClick={() => choose(f.key)}>
							{f.created ? "+" : "±"} {f.key}
						</button>
					))}
				</div>
				<small data-selectable="">
					{file.created ? "Yeni dosya" : file.base.slice(0, 12)} → {file.next.slice(0, 12)} · {file.key}
				</small>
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
			</>
		);
	}
	return (
		<>
			<strong data-selectable="">
				{edit.script} · satır {edit.line}
			</strong>
			<div data-selectable="">{edit.node}</div>
			<p data-selectable="">Agent’ın notu: {edit.summary}</p>
			<div className={s.diff} data-testid="review-diff">
				<pre data-selectable="" data-part="before">
					{edit.before}
				</pre>
				{edit.after ? (
					<pre data-selectable="" data-part="after">
						{edit.after}
					</pre>
				) : (
					<small data-selectable="">Bu satırlar kaldırılacak.</small>
				)}
			</div>
			<small data-selectable="">
				{edit.base.slice(0, 12)} → {edit.next.slice(0, 12)} · Bu kaynak başka örneklerde de kullanılabilir.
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
	const link = useHeld(ReviewDesk, { session, machine: at.machine, folder: at.folder }, READ);
	const held = link.kind === "ready" ? link.held : undefined;
	const status = held?.data.status;
	const action = useAction(held);
	const [message, say] = useState("");
	const [operation, lock] = useState<Operation>();
	const dialog = useRef<HTMLDialogElement>(null);
	const [discard, confirm] = useState(false);
	const [opened, view] = useState<string>();
	const pending = status?.pending,
		undo = status?.undo;
	const disabled = !!operation || status?.busy || !held;
	async function perform(op: Operation) {
		if (disabled || !held || !status?.desk) return;
		const desk = status.desk;
		lock(op);
		say("");
		try {
			const result = await action.overlap(async (ctx) => {
				if (op === "apply" && pending && opened === pending.id)
					return held.plain.apply({ id: pending.id, next: pending.next }, ctx);
				if (op === "undo" && undo) return held.plain.undo({ id: undo.id, base: undo.base }, ctx);
				if (op === "reject" && pending && (await held.plain.reject({ id: pending.id }, ctx))) return "";
				if (
					op === "finish" &&
					(!undo || discard) &&
					(await held.plain.finish({ desk, ...(undo ? { discard: undo.id } : {}) }, ctx))
				)
					return "";
				return "İşlem artık geçerli değil.";
			});
			if (result.kind !== "done") throw Error();
			if (op === "apply" || op === "undo") void refresh?.().catch(() => {});
			if (result.value) {
				say(result.value);
				return;
			}
			confirm(false);
			if (op === "undo") say("Değişiklik geri alındı. Açık sahne kendiliğinden yenilenmez.");
			if (op === "reject") say("Reddedildi. Dosya değişmedi.");
		} catch {
			say("İşlem sonucu doğrulanamadı. Tekrar denemeden önce dosyayı kontrol et.");
		} finally {
			lock(undefined);
		}
	}
	return (
		<>
			{status?.armed && (
				<div className={s.reviewBar} data-testid="review-bar" onKeyDownCapture={requireNewPress}>
					<strong>Review · {pending ? "Öneri hazır" : undo ? "Uygulandı" : "Araç kilidi açık"}</strong>
					<Button
						density="compact"
						hierarchy={pending ? "secondary" : "tertiary"}
						aria-haspopup="dialog"
						onClick={() => {
							say("");
							confirm(false);
							view(pending?.id);
							dialog.current?.showModal();
						}}
					>
						{pending ? "Farkı incele" : undo ? "Geri alma" : "Yönet"}
					</Button>
					<dialog
						className={s.reviewDialog}
						ref={dialog}
						aria-label="Godot Studio Review"
						onKeyDown={closeOnPendingEscape}
					>
						<Stack className={s.reviewTitle} direction="row" gap="small" align="center">
							<strong>
								Review · {pending ? "Değişiklik önerisi" : undo ? "Dosyaya uygulandı" : "Oturum koruması"}
							</strong>
							<IconButton aria-label="Kapat" title="Kapat" onClick={() => dialog.current?.close()}>
								<CloseIcon />
							</IconButton>
						</Stack>
						{status.desk ? (
							<>
								{pending ? (
									<>
										<small data-selectable="">Proje: {at.folder}</small>
										{pending.trial ? (
											<Evidence test={JSON.parse(pending.trial)} />
										) : (
											<small data-selectable="">Bu sürüm için oyun testi kaydı yok.</small>
										)}
										<Diff key={pending.id} edit={pending} />
										{opened !== pending.id && (
											<output data-selectable="">
												Öneri değişti. Onaylamak için pencereyi kapatıp yeni farkı aç.
											</output>
										)}
										<p data-selectable="">
											Uygula, gerçek proje dosyalarına yazar. Sahne otomatik çalıştırılmaz.
										</p>
										<Stack className={s.reviewButtons} direction="row" gap="small" align="center" wrap="wrap">
											<Button
												hierarchy="secondary"
												disabled={disabled}
												pending={operation === "reject"}
												onClick={() => perform("reject")}
											>
												Reddet
											</Button>
											<Button
												hierarchy="primary"
												disabled={disabled || opened !== pending.id}
												pending={operation === "apply"}
												onClick={() => perform("apply")}
											>
												{pending.files ? "Paketi uygula" : "Dosyaya uygula"}
											</Button>
										</Stack>
									</>
								) : undo ? (
									<>
										<small data-selectable="">Proje: {at.folder}</small>
										<strong data-selectable="">{undo.script}</strong>
										<div data-selectable="">{undo.node}</div>
										<p data-selectable="">
											Kayıt diskte. Geri alma kopyası yalnız bu Pi sunucusunun belleğinde. Sunucu veya
											eklenti yeniden başlatılırsa silinir.
										</p>
										<Button
											hierarchy="secondary"
											disabled={disabled}
											pending={operation === "undo"}
											onClick={() => perform("undo")}
										>
											Dosya değişikliğini geri al
										</Button>
									</>
								) : (
									<p data-selectable="">
										Bu oturumda yeni araç çağrıları Godot Studio ile sınırlı. Kaynak izninin bitmesi kilidi
										kaldırmaz. Bekleyen öneri yok.
									</p>
								)}
								{message && <output data-selectable="">{message}</output>}
								{((!pending && undo) || (!pending && message)) && (
									<Button
										hierarchy="secondary"
										disabled={disabled}
										onClick={() => {
											dialog.current?.close();
											reload();
										}}
									>
										Sahneyi yeniden aç
									</Button>
								)}
								{!pending && (
									<>
										<hr />
										<small data-selectable="">
											Review’dan çıkmadan önce agent’ın işini bitirmesini bekle. Çıkışta bu oturumun diğer Pi
											araçları tekrar kullanılabilir.
										</small>
										{undo && !discard ? (
											<Button hierarchy="tertiary" disabled={disabled} onClick={() => confirm(true)}>
												Review’dan çık…
											</Button>
										) : (
											<Button
												hierarchy="secondary"
												semantic={undo ? "negative" : "neutral"}
												disabled={disabled}
												pending={operation === "finish"}
												onClick={() => perform("finish")}
											>
												{undo ? "Geri alma kaydını sil ve çık" : "Review’dan çık"}
											</Button>
										)}
									</>
								)}
							</>
						) : (
							<p data-selectable="">
								Review bu oturumun açıldığı proje klasöründen ve aynı Pi girişinden yönetilebilir.
							</p>
						)}
					</dialog>
				</div>
			)}
			{children(status)}
		</>
	);
}
