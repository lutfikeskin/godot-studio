import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { crc32, inflateSync } from "node:zlib";
import { encodePictures } from "../roam/pictures.ts";

const pixel = { index: 0, width: 1, height: 1, rgb: "+/8A" };
const encode = (captures, expected) => encodePictures(JSON.stringify(captures), expected);

function checkPicture(picture, source) {
	const { index, width, height, rgb } = source;
	const { data } = picture.image;
	assert.ok(data.length <= 1024 * 1024);
	const png = Buffer.from(data, "base64");
	assert.deepEqual(picture, {
		index, width, height,
		sha256: createHash("sha256").update(png).digest("hex"),
		image: { type: "image", mimeType: "image/png", data: png.toString("base64") },
	});
	assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
	let offset = 8;
	function readChunk(name) {
		const length = png.readUInt32BE(offset);
		const start = offset + 8;
		const end = start + length;
		assert.equal(png.toString("latin1", offset + 4, start), name);
		assert.equal(png.readUInt32BE(end), crc32(png.subarray(start, end), crc32(name)));
		offset = end + 4;
		return png.subarray(start, end);
	}
	const header = readChunk("IHDR");
	assert.equal(header.readUInt32BE(), width);
	assert.equal(header.readUInt32BE(4), height);
	assert.deepEqual([...header.subarray(8)], [8, 2, 0, 0, 0]);
	const rows = inflateSync(readChunk("IDAT"));
	assert.equal(readChunk("IEND").length, 0);
	assert.equal(offset, png.length);
	const stride = 3 * width;
	const bytes = Buffer.from(rgb, "base64");
	assert.equal(rows.length, height * (stride + 1));
	for (let y = 0; y < height; y++) {
		const start = y * (stride + 1);
		assert.equal(rows[start], 0);
		assert.deepEqual(rows.subarray(start + 1, start + 1 + stride), bytes.subarray(y * stride, (y + 1) * stride));
	}
}

test("RGB8 pixels round-trip in row order with deterministic PNG bytes and no metadata", () => {
	const captures = [pixel, { index: 23, width: 2, height: 2, rgb: "/wAAAP8AAAD/////" }];
	const pictures = encode(captures, [0, 23]);
	assert.equal(pictures.length, 2);
	pictures.forEach((picture, i) => checkPicture(picture, captures[i]));
	assert.deepEqual(encodePictures(JSON.stringify(captures, null, 2), [0, 23]), pictures);
	assert.equal(encode([{ ...pixel, index: 4 }], [4])[0].sha256, pictures[0].sha256);
});

test("three full-area incompressible landscape, portrait and square captures fit the transport limits", () => {
	const captures = [[0, 640, 360], [11, 360, 640], [23, 480, 480]].map(([index, width, height]) => ({
		index, width, height, rgb: randomBytes(width * height * 3).toString("base64"),
	}));
	for (const capture of captures) assert.equal(capture.rgb.length, 921600);
	const body = JSON.stringify(captures);
	const pictures = encodePictures(body.padEnd(2_800_000), [0, 11, 23]);
	assert.equal(pictures.length, 3);
	pictures.forEach((picture, i) => checkPicture(picture, captures[i]));
	assert.throws(() => encodePictures(body.padEnd(2_800_001), [0, 11, 23]));
});

test("captures match exactly the ordered, distinct requested checks in the completed prefix", () => {
	assert.deepEqual(encode([], []), []);
	for (const [indices, expected] of [
		[[], [0]], [[0], []], [[3], [2]], [[0], [0, 1]], [[0, 1], [0]], [[1, 0], [0, 1]],
		[[0, 0], [0, 0]], [[1, 0], [1, 0]], [[0, 1, 2, 3], [0, 1, 2, 3]],
	]) assert.throws(() => encode(indices.map(index => ({ ...pixel, index })), expected));
	for (const index of [-1, 24, 0.5, "0", false, null]) {
		assert.throws(() => encode([{ ...pixel, index }], [index]));
	}
});

test("only JSON arrays of exact capture objects; errors never echo malformed input", () => {
	for (const body of [
		undefined, false, [], {}, "", "null", JSON.stringify(pixel), `[${JSON.stringify(pixel)},secret]`,
		'[{"index":23,"index":0,"width":1,"height":1,"rgb":"+/8A"}]',
	]) assert.throws(() => encodePictures(body, [0]), err => err instanceof Error && !err.message.includes("secret"));
	for (const value of [
		null, [], 0, "0", {}, { ...pixel, path: "res://capture.png" }, { ...pixel, ["__proto__"]: {} },
		{ ...pixel, type: "capture" }, { ...pixel, rgb: undefined, data: pixel.rgb },
	]) assert.throws(() => encode([value], [0]));
});

test("dimensions, area and tightly packed standard base64 are bounded independently", () => {
	for (const n of [0, -1, 0.5, "1", true, null, 641]) {
		const rgb = n === 641 ? "AAAA".repeat(n) : pixel.rgb;
		assert.throws(() => encode([{ ...pixel, width: n, rgb }], [0]));
		assert.throws(() => encode([{ ...pixel, height: n, rgb }], [0]));
	}
	assert.throws(() => encode([{ ...pixel, width: 640, height: 361, rgb: "AAAA".repeat(640 * 361) }], [0]));
	for (const rgb of [
		undefined, null, 1234, [pixel.rgb], "", "AAA", "AAAAA", "AAAAAAAA", "AA==", "AAA=", "AAAA==",
		"-__A", "-AAA", "_AAA", "A AA", "AAA\n", "\tAAA", "A\0AA", "ŁAAA", "data:image/png;base64,AAAA",
	]) assert.throws(() => encode([{ ...pixel, rgb }], [0]));
});
