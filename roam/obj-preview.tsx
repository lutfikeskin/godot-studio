import { IconButton } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ExpandLessIcon,
	ExpandMoreIcon,
	RestartAltIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useId, useLayoutEffect, useMemo, useRef } from "react";
import { useLanguage } from "./locale.tsx";
import type { ObjModel } from "./obj.ts";
import { initialView, objThumbnail } from "./obj-thumbnail.ts";
import { pngCopy } from "./png-copy.ts";
import s from "./png-import.module.css";

const step = Math.PI / 12;
const controls = [
	{ id: "left", key: "ArrowLeft", Icon: ChevronLeftIcon, dx: -step, dy: 0 },
	{ id: "right", key: "ArrowRight", Icon: ChevronRightIcon, dx: step, dy: 0 },
	{ id: "up", key: "ArrowUp", Icon: ExpandLessIcon, dx: 0, dy: -step },
	{ id: "down", key: "ArrowDown", Icon: ExpandMoreIcon, dx: 0, dy: step },
	{ id: "reset", key: "Home", Icon: RestartAltIcon, dx: undefined, dy: 0 },
] as const;

export function ObjPreview({
	model,
	name,
	onPaint,
}: {
	model: ObjModel;
	name: string;
	onPaint: (status: "ready" | "failed") => void;
}) {
	const t = pngCopy[useLanguage()];
	const hint = useId();
	const canvas = useRef<HTMLCanvasElement>(null);
	const turn = useRef<((dx?: number, dy?: number) => void) | undefined>(undefined);
	const drag = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
	const thumbnail = useMemo(() => objThumbnail(model), [model]);
	useLayoutEffect(() => {
		const ctx = canvas.current?.getContext("2d");
		if (!ctx) return onPaint("failed");
		let image: ImageData | undefined;
		let { yaw, pitch } = initialView;
		let pending: number | undefined;
		const paint = () => {
			pending = undefined;
			try {
				image ??= new ImageData(thumbnail.pixels, thumbnail.width, thumbnail.height);
				thumbnail.draw(yaw, pitch);
				ctx.putImageData(image, 0, 0);
				onPaint("ready");
			} catch {
				onPaint("failed");
			}
		};
		paint();
		turn.current = (dx, dy = 0) => {
			if (dx === undefined) ({ yaw, pitch } = initialView);
			else {
				yaw = (yaw + dx) % (2 * Math.PI);
				pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch + dy));
			}
			// Coalesce input bursts. No animation loop or work while idle.
			pending ??= window.setTimeout(paint, 34);
		};
		return () => {
			window.clearTimeout(pending);
			turn.current = undefined;
		};
	}, [thumbnail, onPaint]);
	function rotate(event: KeyboardEvent<HTMLCanvasElement>) {
		if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
		const action = controls.find(({ key }) => key === event.key);
		if (!action) return;
		event.preventDefault();
		event.stopPropagation();
		turn.current?.(action.dx, action.dy);
	}
	return (
		<div className={s.mesh}>
			<canvas
				ref={canvas}
				data-testid="obj-preview"
				width={thumbnail.width}
				height={thumbnail.height}
				tabIndex={0}
				aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home"
				aria-label={`${t.meshView} · ${name}`}
				aria-describedby={hint}
				onKeyDown={rotate}
				onPointerDown={(e) => {
					if (!e.isPrimary || e.button !== 0 || drag.current) return;
					e.currentTarget.focus({ preventScroll: true });
					e.currentTarget.setPointerCapture(e.pointerId);
					drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
				}}
				onPointerMove={(e) => {
					const last = drag.current;
					if (!last || last.id !== e.pointerId) return;
					turn.current?.((e.clientX - last.x) * 0.018, (e.clientY - last.y) * 0.018);
					last.x = e.clientX;
					last.y = e.clientY;
				}}
				onLostPointerCapture={(e) => {
					if (drag.current?.id === e.pointerId) drag.current = undefined;
				}}
			/>
			<div className={s.meshButtons}>
				{controls.map(({ id, Icon, dx, dy }) => (
					<IconButton
						key={id}
						type="button"
						density="compact"
						hierarchy="secondary"
						aria-label={t.meshControls[id]}
						title={t.meshControls[id]}
						data-testid={`obj-${id}`}
						data-obj-control=""
						onClick={() => turn.current?.(dx, dy)}
					>
						<Icon />
					</IconButton>
				))}
			</div>
			<small id={hint}>{t.meshHint}</small>
		</div>
	);
}
