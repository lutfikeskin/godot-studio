import type { ObjModel } from "./obj.ts";

export const initialView = { yaw: -0.54, pitch: 0.38 };

function edgeSquared(points: Float64Array, a: number, b: number) {
	return (points[a] - points[b]) ** 2 + (points[a + 1] - points[b + 1]) ** 2 + (points[a + 2] - points[b + 2]) ** 2;
}

// A projected triangle's width and height cannot exceed its longest edge.
// Bound the sum of raster loops, even for 2,048 overlapping full-size faces,
// without penalizing a finely tessellated surface made of small triangles.
function resolution(points: Float64Array) {
	let work = 0;
	for (let i = 0; i < points.length; i += 9) {
		work += Math.max(edgeSquared(points, i, i + 3), edgeSquared(points, i, i + 6), edgeSquared(points, i + 3, i + 6));
	}
	// height² × work ≤ 2.5M; the 10% framing margin also covers rounding
	// out to whole pixels. Keep a fixed 6:5 aspect at every resolution.
	const units = Math.min(64, Math.floor(Math.sqrt(2_500_000 / work) / 5));
	return { width: units * 6, height: units * 5 };
}

// A local, two-sided orthographic view of validateObj's expanded triangles.
// Center and fit the bounds' enclosing sphere once so orbiting never crops or zooms.
export function objThumbnail({ info, min, positions, normals }: ObjModel) {
	const center = min.map((v, i) => v + info.size[i] / 2);
	const diameter = Math.hypot(...info.size);
	const points = Float64Array.from(positions, (v, i) => (v - center[i % 3]) / diameter);
	const { width, height } = resolution(points);
	const scale = 0.9 * height;
	const screen = new Float64Array(points.length);
	const depth = new Float64Array(width * height);
	const pixels = new Uint8ClampedArray(width * height * 4);
	const faces = Array.from({ length: info.triangles }, (_, index) => {
		const i = index * 9;
		const nx = normals[i] + normals[i + 3] + normals[i + 6];
		const ny = normals[i + 1] + normals[i + 4] + normals[i + 7];
		const nz = normals[i + 2] + normals[i + 5] + normals[i + 8];
		const length = Math.hypot(nx, ny, nz) || 1;
		return { i, nx: nx / length, ny: ny / length, nz: nz / length };
	});

	function draw(yaw: number, pitch: number) {
		const cy = Math.cos(yaw),
			sy = Math.sin(yaw);
		const cp = Math.cos(pitch),
			sp = Math.sin(pitch);
		for (let i = 0; i < points.length; i += 3) {
			const x = points[i],
				y = points[i + 1],
				z = points[i + 2];
			const d = cy * z - sy * x;
			screen[i] = (width - 1) / 2 + scale * (cy * x + sy * z);
			screen[i + 1] = (height - 1) / 2 - scale * (cp * y - sp * d);
			screen[i + 2] = sp * y + cp * d;
		}
		pixels.fill(0);
		depth.fill(-Infinity);
		for (const { i, nx, ny, nz } of faces) {
			const z = cy * nz - sy * nx;
			const light = -0.45 * (cy * nx + sy * nz) + 0.72 * (cp * ny - sp * z) + 0.5 * (sp * ny + cp * z);
			triangle(i, (1 + light) / 2);
		}
		// A flat model seen exactly edge-on can miss every pixel center. Only
		// in that case show the projected lines; never trace over a filled face.
		if (!pixels.includes(255)) outline();
	}

	function outline() {
		const color = new Uint8ClampedArray([50, 145, 205, 255]);
		for (let i = 0; i < screen.length; i += 3) {
			const j = i % 9 === 6 ? i - 6 : i + 3;
			const dx = screen[j] - screen[i];
			const dy = screen[j + 1] - screen[i + 1];
			const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
			for (let k = 0; k <= steps; k++) {
				const x = Math.round(screen[i] + (k * dx) / steps);
				const y = Math.round(screen[i + 1] + (k * dy) / steps);
				pixels.set(color, 4 * (y * width + x));
			}
		}
	}

	function triangle(i: number, light: number) {
		const ax = screen[i],
			ay = screen[i + 1],
			az = screen[i + 2];
		const bx = screen[i + 3],
			by = screen[i + 4],
			bz = screen[i + 5];
		const cx = screen[i + 6],
			cy = screen[i + 7],
			cz = screen[i + 8];
		const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
		if (Math.abs(area) < 1e-10) return;
		const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
		const right = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx)));
		const top = Math.max(0, Math.ceil(Math.min(ay, by, cy)));
		const bottom = Math.min(height - 1, Math.floor(Math.max(ay, by, cy)));

		// Barycentric weights for B and C. The sign of area handles either
		// winding. Interpolate depth at each pixel, not at the face centroid.
		const ux = (cy - ay) / area,
			uy = (ax - cx) / area;
		const vx = (ay - by) / area,
			vy = (bx - ax) / area;
		const border = 0.65 / Math.abs(area);
		const edgeA = border * Math.hypot(bx - cx, by - cy);
		const edgeB = border * Math.hypot(ax - cx, ay - cy);
		const edgeC = border * Math.hypot(ax - bx, ay - by);
		const r = 27 + 110 * light * light,
			g = 63 + 160 * light,
			b = 136 + 104 * light;
		for (let y = top; y <= bottom; y++) {
			let u = (left - ax) * ux + (y - ay) * uy;
			let v = (left - ax) * vx + (y - ay) * vy;
			for (let x = left; x <= right; x++, u += ux, v += vx) {
				const w = 1 - u - v;
				if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
				const z = w * az + u * bz + v * cz;
				const at = y * width + x;
				if (z <= depth[at]) continue;
				depth[at] = z;
				const tint = w < edgeA || u < edgeB || v < edgeC ? 0.78 : 1;
				pixels[4 * at] = r * tint;
				pixels[4 * at + 1] = g * tint;
				pixels[4 * at + 2] = b * tint;
				pixels[4 * at + 3] = 255;
			}
		}
	}
	return { width, height, pixels, draw };
}
