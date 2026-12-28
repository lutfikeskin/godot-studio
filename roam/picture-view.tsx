import { Button, IconButton, SegmentedControl, Stack } from "@earendil-works/elanor-react";
import { CloseIcon, ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { evidenceCopy } from "./evidence-copy.ts";
import type { PictureResult } from "./frame-access.ts";
import { useLanguage } from "./locale.tsx";
import s from "./studio.module.css";
import type { Trial } from "./trial.ts";

type Picture = NonNullable<Trial["pictures"]>[number];
type LoadedPicture = Picture & { url: string };
type Props = { test: Trial; load: (index: number) => Promise<PictureResult | undefined> };

function validId(id: string) {
	return typeof id === "string" && id.length > 0 && id.length <= 64;
}

function validSize(n: number) {
	return Number.isInteger(n) && n > 0 && n <= 640;
}

async function checkedPng(test: Trial, picture: Picture, reply?: PictureResult) {
	const { index, width, height, sha256 } = picture;
	if (
		reply?.available !== true ||
		reply.id !== test.id ||
		reply.revision !== test.revision ||
		reply.index !== index ||
		reply.width !== width ||
		reply.height !== height ||
		reply.sha256 !== sha256 ||
		reply.image?.type !== "image" ||
		reply.image.mimeType !== "image/png"
	)
		throw Error();
	const { data } = reply.image;
	if (typeof data !== "string" || data.length > 1_048_576) throw Error();
	const raw = atob(data);
	if (!raw.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") || btoa(raw) !== data) throw Error();
	const bytes = new Uint8Array(raw.length);
	for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
	// Check the PNG's actual dimensions before giving it to the browser's decoder.
	const header = new DataView(bytes.buffer);
	if (header.getUint32(16) !== width || header.getUint32(20) !== height) throw Error();
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
	if (Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("") !== sha256) throw Error();
	return new Blob([bytes], { type: "image/png" });
}

export function PictureStrip({ test, load }: Props) {
	const t = evidenceCopy[useLanguage()];
	const { pictures } = test;
	if (!pictures?.length) return null;
	if (
		!validId(test.id) ||
		!validId(test.revision) ||
		!Array.isArray(pictures) ||
		pictures.length > 3 ||
		!pictures.every(
			(p, i) =>
				p &&
				Number.isInteger(p.index) &&
				p.index >= 0 &&
				p.index <= 23 &&
				(!i || p.index > pictures[i - 1].index) &&
				test.frames?.[i] === p.index &&
				test.steps[p.index]?.op === "check" &&
				test.observations[p.index]?.index === p.index &&
				validSize(p.width) &&
				validSize(p.height) &&
				p.width * p.height <= 230_400 &&
				/^[a-f0-9]{64}$/.test(p.sha256),
		)
	)
		return <ErrorLine text={t.invalidFrames} />;
	// A different report must never inherit a previous selection or pending request.
	const key = JSON.stringify([test.id, test.revision, pictures]);
	return <Gallery key={key} test={test} load={load} pictures={pictures} />;
}

function Gallery({ test, load, pictures }: Props & { pictures: Picture[] }) {
	const t = evidenceCopy[useLanguage()];
	const [state, setState] = useState<"hidden" | "loading" | "error" | LoadedPicture[]>("hidden");
	const request = useRef<LoadedPicture[] | null>(null);
	const release = useCallback(() => {
		for (const { url } of request.current ?? []) URL.revokeObjectURL(url);
		request.current = null;
	}, []);
	useLayoutEffect(() => release, [release]);

	function clear(next: "hidden" | "error") {
		release();
		setState(next);
	}
	async function show() {
		if (request.current) return;
		const frames: LoadedPicture[] = [];
		request.current = frames;
		setState("loading");
		try {
			for (const picture of pictures) {
				const reply = await load(picture.index);
				if (request.current !== frames) return;
				const png = await checkedPng(test, picture, reply);
				if (request.current !== frames) return;
				frames.push({ ...picture, url: URL.createObjectURL(png) });
			}
			setState(frames);
		} catch {
			if (request.current === frames) clear("error");
		}
	}
	const loaded = Array.isArray(state);
	return (
		<div className={s.pictureStrip}>
			<Stack className={s.pictureBar} direction="row" align="center" gap="xSmall" wrap="wrap">
				<Button
					density="compact"
					hierarchy="secondary"
					aria-expanded={loaded}
					onClick={loaded || state === "loading" ? () => clear("hidden") : show}
				>
					{loaded ? t.hideFrames : state === "loading" ? t.cancel : t.showFrames}
				</Button>
				<Stack direction="row" align="center" gap="xSmall">
					{state === "loading" && <WorkingMark working />}
					<output>{state === "loading" ? t.loadingFrames : t.frameCount(pictures.length)}</output>
				</Stack>
			</Stack>
			{state === "error" && <ErrorLine text={t.loadFailed} />}
			{loaded && <Viewer test={test} pictures={state} onError={() => clear("error")} />}
		</div>
	);
}

function Viewer({ test, pictures, onError }: { test: Trial; pictures: LoadedPicture[]; onError: () => void }) {
	const t = evidenceCopy[useLanguage()];
	const dialog = useRef<HTMLDialogElement>(null);
	const [view, select] = useState<number | "all">();
	return (
		<>
			<div className={s.pictureThumbs}>
				{pictures.map(({ index, url }) => (
					<button
						key={index}
						type="button"
						aria-haspopup="dialog"
						aria-label={t.enlarge(index + 1)}
						onClick={() => {
							select(index);
							dialog.current?.showModal();
						}}
					>
						<img data-testid="test-picture" src={url} alt="" draggable={false} onError={onError} />
						{t.step(index + 1)}
					</button>
				))}
			</div>
			<small data-selectable="">{t.visualNote}</small>
			<dialog
				ref={dialog}
				aria-label={t.testFrames}
				className={s.pictureDialog}
				data-compare={view === "all"}
				onClose={() => select(undefined)}
			>
				<Stack className={s.pictureBar} direction="row" align="center" gap="xSmall">
					<strong>{t.testFrames}</strong>
					<IconButton aria-label={t.close} title={t.close} onClick={() => dialog.current?.close()}>
						<CloseIcon />
					</IconButton>
				</Stack>
				<small data-selectable="">
					{test.scene} · {t.revision(test.revision.slice(0, 8))}
				</small>
				{pictures.length > 1 && (
					<SegmentedControl.Root
						className={s.pictureTabs}
						aria-label={t.frameView}
						density="compact"
						value={view === undefined ? [] : [String(view)]}
						onValueChange={([next]) => {
							if (next !== undefined) select(next === "all" ? "all" : Number(next));
						}}
					>
						{pictures.map(({ index }) => (
							<SegmentedControl.Item key={index} value={String(index)}>
								{t.step(index + 1)}
							</SegmentedControl.Item>
						))}
						<SegmentedControl.Item value="all">{t.compare}</SegmentedControl.Item>
					</SegmentedControl.Root>
				)}
				<div className={s.pictureGrid} aria-live="polite">
					{pictures.map(({ index, width, height, url }) =>
						view === "all" || view === index ? (
							<figure key={index}>
								<img
									data-testid="enlarged-picture"
									src={url}
									alt={t.frameAlt(index + 1)}
									onError={onError}
									draggable={false}
								/>
								<figcaption data-selectable="">
									{t.step(index + 1)} · {test.observations[index].elapsed} ms · {width} × {height}
								</figcaption>
							</figure>
						) : null,
					)}
				</div>
			</dialog>
		</>
	);
}
