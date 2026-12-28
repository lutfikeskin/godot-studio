import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useRef, useState } from "react";
import { ReviewDesk, type ReviewPreview, type ReviewStatus } from "./frame-access.ts";
import s from "./studio.module.css";
import { Evidence } from "./trial-view.tsx";

const READ = ["status"] as const;
function Diff({ edit }: { edit: ReviewPreview }) {
	const [key, choose] = useState("");
	if (edit.files?.length) {
		const file = edit.files.find((f) => f.key === key) ?? edit.files[0];
		return (
			<>
				<p>Agent’ın notu: {edit.summary}</p>
				<strong>{edit.files.length} dosya · tek işlem</strong>
				<div className={s.fileTabs}>
					{edit.files.map((f) => (
						<button type="button" key={f.key} aria-pressed={f === file} onClick={() => choose(f.key)}>
							{f.created ? "+" : "±"} {f.key}
						</button>
					))}
				</div>
				<small>
					{file.created ? "Yeni dosya" : file.base.slice(0, 12)} → {file.next.slice(0, 12)} · {file.key}
				</small>
				<div className={s.diff} data-testid="bundle-diff" key={file.key}>
					{!file.created && <pre data-part="before">{file.before}</pre>}
					<pre data-part="after">{file.after}</pre>
				</div>
			</>
		);
	}
	return (
		<>
			<strong>
				{edit.script} · satır {edit.line}
			</strong>
			<div>{edit.node}</div>
			<p>Agent’ın notu: {edit.summary}</p>
			<div className={s.diff} data-testid="review-diff">
				<pre data-part="before">{edit.before}</pre>
				{edit.after ? <pre data-part="after">{edit.after}</pre> : <small>Bu satırlar kaldırılacak.</small>}
			</div>
			<small>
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
	const [busy, lock] = useState(false);
	const dialog = useRef<HTMLDialogElement>(null);
	const [discard, confirm] = useState(false);
	const [opened, view] = useState<string>();
	const pending = status?.pending,
		undo = status?.undo;
	const disabled = busy || status?.busy || !held;
	async function perform(op: "apply" | "reject" | "undo" | "finish") {
		if (disabled || !held || !status?.desk) return;
		const desk = status.desk;
		lock(true);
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
			lock(false);
		}
	}
	return (
		<>
			{status?.armed && (
				<div className={s.reviewBar} data-testid="review-bar">
					<strong>Review · {pending ? "Öneri hazır" : undo ? "Uygulandı" : "Araç kilidi açık"}</strong>
					<button
						type="button"
						onClick={() => {
							say("");
							confirm(false);
							view(pending?.id);
							dialog.current?.showModal();
						}}
					>
						{pending ? "Farkı incele" : undo ? "Geri alma" : "Yönet"}
					</button>
					<dialog className={s.reviewDialog} ref={dialog} aria-label="Godot Studio Review">
						<div className={s.reviewTitle}>
							<strong>
								Review · {pending ? "Değişiklik önerisi" : undo ? "Dosyaya uygulandı" : "Oturum koruması"}
							</strong>
							<button type="button" onClick={() => dialog.current?.close()}>
								Kapat
							</button>
						</div>
						{status.desk ? (
							<>
								{pending ? (
									<>
										<small>Proje: {at.folder}</small>
										{pending.trial ? (
											<Evidence test={JSON.parse(pending.trial)} />
										) : (
											<small>Bu sürüm için oyun testi kaydı yok.</small>
										)}
										<Diff key={pending.id} edit={pending} />
										{opened !== pending.id && (
											<output>Öneri değişti. Onaylamak için pencereyi kapatıp yeni farkı aç.</output>
										)}
										<p>Uygula, gerçek proje dosyalarına yazar. Sahne otomatik çalıştırılmaz.</p>
										<div className={s.reviewButtons}>
											<button type="button" disabled={disabled} onClick={() => perform("reject")}>
												Reddet
											</button>
											<button
												type="button"
												className={s.writeNow}
												disabled={disabled || opened !== pending.id}
												onClick={() => perform("apply")}
											>
												{pending.files ? "Paketi uygula" : "Dosyaya uygula"}
											</button>
										</div>
									</>
								) : undo ? (
									<>
										<small>Proje: {at.folder}</small>
										<strong>{undo.script}</strong>
										<div>{undo.node}</div>
										<p>
											Kayıt diskte. Geri alma kopyası yalnız bu Pi sunucusunun belleğinde. Sunucu veya
											eklenti yeniden başlatılırsa silinir.
										</p>
										<button type="button" disabled={disabled} onClick={() => perform("undo")}>
											Dosya değişikliğini geri al
										</button>
									</>
								) : (
									<p>
										Bu oturumda yeni araç çağrıları Godot Studio ile sınırlı. Kaynak izninin bitmesi kilidi
										kaldırmaz. Bekleyen öneri yok.
									</p>
								)}
								{message && <output>{message}</output>}
								{((!pending && undo) || (!pending && message)) && (
									<button
										type="button"
										disabled={disabled}
										onClick={() => {
											dialog.current?.close();
											reload();
										}}
									>
										Sahneyi yeniden aç
									</button>
								)}
								{!pending && (
									<>
										<hr />
										<small>
											Review’dan çıkmadan önce agent’ın işini bitirmesini bekle. Çıkışta bu oturumun diğer Pi
											araçları tekrar kullanılabilir.
										</small>
										{undo && !discard ? (
											<button type="button" disabled={disabled} onClick={() => confirm(true)}>
												Review’dan çık…
											</button>
										) : (
											<button type="button" disabled={disabled} onClick={() => perform("finish")}>
												{undo ? "Geri alma kaydını sil ve çık" : "Review’dan çık"}
											</button>
										)}
									</>
								)}
							</>
						) : (
							<p>Review bu oturumun açıldığı proje klasöründen ve aynı Pi girişinden yönetilebilir.</p>
						)}
					</dialog>
				</div>
			)}
			{children(status)}
		</>
	);
}
