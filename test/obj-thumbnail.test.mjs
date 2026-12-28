import assert from "node:assert/strict";
import { test } from "node:test";
import { validateObj } from "../roam/obj.ts";
import { initialView, objThumbnail } from "../roam/obj-thumbnail.ts";

function render(source, { yaw, pitch } = initialView) {
	const image = objThumbnail(validateObj(new TextEncoder().encode(source)));
	image.draw(yaw, pitch);
	return image;
}

function pixel({ width, pixels }, x, y) {
	const i = 4 * (y * width + x);
	return [...pixels.subarray(i, i + 4)];
}

const tetrahedron = `v -1 -1 0
v 1 -1 0
v 0 1 0
v 0 0 -0.25
f 1 2 3
f 1 4 2
f 2 4 3
f 3 4 1
`;

test("a shallow tetrahedron's front hides the whole rear face, even if its centroid is closer", () => {
	const image = render(tetrahedron);
	assert.deepEqual([image.width, image.height], [384, 320]);
	// The fourth vertex projects inside the front triangle. A centroid sort
	// paints the right rear face over (218, 168) but not over (165, 168).
	const front = pixel(image, 165, 168);
	assert.equal(front[3], 255);
	assert.deepEqual(pixel(image, 218, 168), front);
	const reversed = render(tetrahedron.split("f 1 2 3")[0] + "f 3 4 1\nf 2 4 3\nf 1 4 2\nf 1 2 3\n");
	assert.deepEqual(reversed.pixels, image.pixels);
});

test("intersecting triangles switch depth within a face and render both windings", () => {
	const vertices = `v -1 -1 -1
v 1 -1 1
v 0 1 0
v -1 -1 1
v 1 -1 -1
vn 0 0 1
vn 0 0 -1
`;
	const a = "f 1//1 2//1 3//1\n";
	const b = "f 5//2 4//2 3//2\n";
	const view = { yaw: 0, pitch: 0 };
	const image = render(vertices + a + b, view);
	assert.deepEqual(render(vertices + b + a, view).pixels, image.pixels);
	const left = pixel(image, 170, 190);
	const right = pixel(image, 214, 190);
	assert.equal(left[3], 255);
	assert.equal(right[3], 255);
	assert(left[1] < right[1], "the left and right samples must be on opposite sides of the intersection");
});

test("an edge-on view retains a narrow silhouette without filling the background", () => {
	const image = render("v 0 0 0\nv 0 0 1\nv 0 1 0\nf 1 2 3\n", { yaw: 0, pitch: 0 });
	const samples = image.pixels.filter((alpha, i) => i % 4 === 3 && alpha !== 0).length;
	assert(samples > image.height / 2 && samples <= image.height);
	assert.deepEqual(pixel(image, 0, 0), [0, 0, 0, 0]);
});

test("orbit fits translated geometry, clears old pixels and resets exactly", () => {
	const image = render(`v 99996 -12 2
v 100000 -12 4
v 99997 -10 3
f 1 2 3
`);
	const { width, height, pixels } = image;
	const original = pixels.slice();
	for (let i = 0; i < 12; i++) {
		image.draw((i * Math.PI) / 6, Math.sin(i));
		let covered = 0;
		for (let j = 0; j < pixels.length / 4; j++) {
			if (!pixels[4 * j + 3]) continue;
			const x = j % width, y = Math.floor(j / width);
			assert(x > 0 && x < width - 1 && y > 0 && y < height - 1);
			covered++;
		}
		assert(covered > 100);
	}
	assert.notDeepEqual(pixels, original);
	image.draw(initialView.yaw, initialView.pitch);
	assert.deepEqual(pixels, original);
});

test("2,048 overlapping faces reduce raster work, a 2,048-triangle grid retains detail", () => {
	// A diagonal spanning the mesh's entire bounding box maximizes the work estimate.
	const stack = render("v -1 -1 0\nv 1 -1 0\nv 1 1 0\n" + "f 1 2 3\n".repeat(2048));
	assert(stack.width * stack.height * 2048 <= 2_500_000);
	assert(stack.pixels.includes(255), "overlap must not discard the visible triangle");
	const lines = [];
	for (let y = 0; y <= 32; y++) {
		for (let x = 0; x <= 32; x++) lines.push(`v ${x} ${y} 0`);
	}
	for (let y = 0; y < 32; y++) {
		for (let x = 0; x < 32; x++) {
			const i = y * 33 + x + 1;
			lines.push(`f ${i} ${i + 1} ${i + 33}`, `f ${i + 1} ${i + 34} ${i + 33}`);
		}
	}
	const grid = render(lines.join("\n"), { yaw: 0, pitch: 0 });
	assert.deepEqual([grid.width, grid.height], [384, 320]);
	for (let x = 100; x < 280; x++) assert.equal(pixel(grid, x, 160)[3], 255, "gap between adjacent triangles");
});
