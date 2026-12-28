import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32, deflateRawSync, deflateSync, gzipSync, inflateSync } from "node:zlib";
import { validatePng } from "../roam/png.ts";

// Synthetic inputs only. Keep assertion failures free of file and pixel contents.
const signature = Buffer.from("89504e470d0a1a0a", "hex");
const file = (...chunks) => Buffer.concat([signature, ...chunks]);
const uint = n => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]);
function chunk(name, data = []) {
	const kind = Buffer.from(name, "latin1");
	const body = Buffer.from(data);
	return Buffer.concat([uint(body.length), kind, body, uint(crc32(body, crc32(kind)))]);
}
function header(width = 1, height = 1, color = 6, depth = 8, methods = [0, 0, 0]) {
	return chunk("IHDR", [...uint(width), ...uint(height), depth, color, ...methods]);
}
const end = chunk("IEND");
const rows = [0, 12, 34, 56, 78];
const compressed = deflateSync(Buffer.from(rows));
const idat = chunk("IDAT", compressed);
const text = chunk("tEXt", "Comment\0private metadata");
const rgb = chunk("sRGB", [0]);
const time = chunk("tIME", [7, 230, 1, 2, 3, 4, 5]);
const phys = chunk("pHYs", [...uint(3780), ...uint(3780), 1]);
const palette = chunk("PLTE", [1, 2, 3, 4, 5, 6, 7, 8, 9]);
const before = (...chunks) => file(header(), ...chunks, idat, end);
function rejects(input) {
	assert.throws(() => validatePng(input), e => e instanceof Error && e.message === "Invalid or unsupported PNG.");
}

// Forward filtering, independent of the decoder. Rotate filters so each one is
// tested on the first row as well as on rows with preceding pixels.
function filtered(samples, stride, first) {
	const bytes = [];
	for (let i = 0; i < samples.length; i++) {
		const filter = (first + Math.floor(i / stride)) % 5;
		if (i % stride === 0) bytes.push(filter);
		const a = i % stride >= 4 ? samples[i - 4] : 0;
		const b = samples[i - stride] ?? 0;
		const c = i % stride >= 4 ? samples[i - stride - 4] ?? 0 : 0;
		const distance = x => Math.abs(a + b - c - x);
		const nearest = [a, b, c].reduce((x, y) => distance(x) <= distance(y) ? x : y);
		bytes.push(samples[i] - [0, a, b, Math.floor((a + b) / 2), nearest][filter]);
	}
	return Buffer.from(bytes);
}

function checkPreview(input, width, height, expected) {
	const copy = Buffer.from(input);
	const image = validatePng(input);
	assert.ok(input.equals(copy));
	assert.equal(image.width, width);
	assert.equal(image.height, height);
	const { png } = image;
	assert.ok(Buffer.isBuffer(png) && png !== input);
	// Exactly IHDR, a single IDAT and IEND. Verify the framing and all CRCs.
	const length = png.readUInt32BE(33);
	const stream = png.subarray(41, 41 + length);
	assert.ok(png.equals(file(header(width, height), chunk("IDAT", stream), end)));
	const { buffer, engine } = inflateSync(stream, { info: true, maxOutputLength: (4 * width + 1) * height });
	assert.equal(engine.bytesWritten, length);
	const pixels = Buffer.from(expected);
	assert.equal(pixels.length, 4 * width * height);
	for (let y = 0; y < height; y++) {
		const start = y * (4 * width + 1);
		assert.equal(buffer[start], 0);
		assert.ok(buffer.subarray(start + 1, start + 1 + 4 * width).equals(pixels.subarray(4 * width * y, 4 * width * (y + 1))));
	}
	return png;
}

test("RGBA8: every filter, IDAT splits and stripped metadata yield the same canonical pixels and bytes", () => {
	const samples = Array.from({ length: 4 * 3 * 5 }, (_, i) => (i * i * 73 + i * 99) % 256);
	samples.splice(0, 8, 231, 72, 93, 0, 20, 61, 128, 255);
	const chroma = chunk("cHRM", [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000].flatMap(n => [...uint(n)]));
	let canonical;
	for (let first = 0; first < 5; first++) {
		const stream = deflateSync(filtered(samples, 12, first), { level: first });
		const input = file(
			header(3, 5), text, rgb, chunk("gAMA", uint(45455)), chroma, chunk("sBIT", [8, 8, 8, 8]),
			palette, chunk("bKGD", [0, 1, 0, 2, 0, 3]), phys,
			chunk("IDAT", stream.subarray(0, 1)), chunk("IDAT"), chunk("IDAT", stream.subarray(1)), text, time, end,
		);
		const png = checkPreview(input, 3, 5, samples);
		assert.ok(!png.includes("private metadata"));
		canonical ??= png;
		assert.ok(png.equals(canonical) && validatePng(png).png.equals(canonical));
	}
});

test("RGB, gray, gray+alpha and indexed 8-bit samples retain exact colors, keys and partial alpha", () => {
	function row(color, extras, input, expected) {
		const data = chunk("IDAT", deflateSync(Buffer.from(input)));
		checkPreview(file(header(3, 1, color), ...extras, data, end), 3, 1, expected);
	}
	const rgbRow = [1, 1, 2, 3, 0, 0, 1, 0, 0, 255]; // Sub filter, third pixel wraps
	row(2, [], rgbRow, [1, 2, 3, 255, 1, 2, 4, 255, 1, 2, 3, 255]);
	row(2, [palette, chunk("tRNS", [0, 1, 0, 2, 0, 3])], rgbRow, [1, 2, 3, 0, 1, 2, 4, 255, 1, 2, 3, 0]);
	row(0, [chunk("tRNS", [0, 22])], [0, 0, 22, 255], [0, 0, 0, 255, 22, 22, 22, 0, 255, 255, 255, 255]);
	row(4, [], [0, 1, 23, 45, 0, 67, 255], [1, 1, 1, 23, 45, 45, 45, 0, 67, 67, 67, 255]);
	row(3, [palette, chunk("tRNS", [0, 128]), chunk("bKGD", [0])], [1, 0, 1, 1], [1, 2, 3, 0, 4, 5, 6, 128, 7, 8, 9, 255]);
	const full = chunk("PLTE", [...Buffer.alloc(765), 12, 34, 56]);
	row(3, [full], [0, 255, 0, 255], [12, 34, 56, 255, 0, 0, 0, 255, 12, 34, 56, 255]);
});

test("inclusive byte, chunk and dimension limits", () => {
	const padded = n => before(chunk("tEXt", `A\0${"a".repeat(n - before().length - 14)}`));
	checkPreview(padded(131_072), 1, 1, rows.slice(1));
	rejects(padded(131_073));
	checkPreview(before(...Array(125).fill(text)), 1, 1, rows.slice(1));
	rejects(before(...Array(126).fill(text)));
	function blank(w, h) {
		return file(header(w, h), chunk("IDAT", deflateSync(Buffer.alloc((4 * w + 1) * h))), end);
	}
	checkPreview(blank(512, 512), 512, 512, Buffer.alloc(2048 * 512));
	rejects(blank(513, 1));
	rejects(blank(1, 513));
});

test("invalid type, signature, truncation, CRC, length, duplicated critical chunks and trailing bytes", () => {
	const good = before(text);
	for (const value of [null, {}, [], new Uint8Array(good), "private"]) rejects(value);
	for (let length = 0; length < good.length; length++) rejects(good.subarray(0, length));
	for (let index = 0; index < good.length; index++) {
		const bad = Buffer.from(good);
		bad[index] ^= 1;
		rejects(bad);
	}
	for (const bad of [
		file(header(), uint(0xffffffff), idat, end), file(chunk("IHDR"), idat, end), file(header(), end),
		file(text, header(), idat, end), before(header()), before(end), file(header(), idat, chunk("IEND", [1])),
		file(header(), idat, end, end), Buffer.concat([good, Buffer.alloc(1)]), Buffer.concat([good, good]),
		file(header(), chunk("\xc9DAT", compressed), end),
	]) rejects(bad);
});

test("only static non-interlaced 8-bit headers and recognized chunks", () => {
	for (const n of [0, 0xffffffff]) {
		rejects(file(header(n, 1), idat, end));
		rejects(file(header(1, n), idat, end));
	}
	for (const color of [1, 5, 7, 255]) rejects(file(header(1, 1, color), idat, end));
	for (const depth of [0, 1, 2, 4, 16]) rejects(file(header(1, 1, 6, depth), idat, end));
	for (const methods of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0, 0]]) {
		rejects(file(header(1, 1, 6, 8, methods), idat, end));
	}
	for (const name of ["acTL", "fcTL", "fdAT", "iCCP", "zTXt", "iTXt", "eXIf", "FOOB", "foOb", "iDat"]) {
		rejects(before(chunk(name, Buffer.alloc(8))));
	}
});

test("one complete bounded zlib stream, exact row count and valid filters on every row", () => {
	const pixels = Buffer.from(rows);
	const badAdler = Buffer.from(compressed);
	badAdler[badAdler.length - 1] ^= 1;
	for (const stream of [
		Buffer.alloc(0), compressed.subarray(0, -1), badAdler, deflateRawSync(pixels), gzipSync(pixels),
		deflateSync(pixels, { dictionary: pixels }), Buffer.concat([compressed, Buffer.alloc(1)]),
		Buffer.concat([compressed, compressed]), deflateSync(pixels.subarray(1)), deflateSync(Buffer.alloc(6)),
		deflateSync(Buffer.alloc(4 * 1024 * 1024)),
	]) rejects(file(header(), chunk("IDAT", stream), end));
	rejects(file(header(), idat, idat, end));
	rejects(file(header(), idat, text, chunk("IDAT"), end));
	for (const filter of [5, 255]) {
		const bad = deflateSync(Buffer.from([...rows, filter, 1, 2, 3, 4]));
		rejects(file(header(1, 2), chunk("IDAT", bad), end));
	}
});

test("metadata must be well formed, ordered and unique where required", () => {
	for (const part of [rgb, palette, time, phys]) rejects(before(part, part));
	for (const part of [rgb, palette, phys]) rejects(file(header(), idat, part, end));
	rejects(before(palette, rgb));
	rejects(before(chunk("bKGD", Buffer.alloc(6)), palette));
	for (const part of [
		chunk("sRGB", [4]), chunk("sRGB"), chunk("pHYs", Buffer.alloc(8)), chunk("pHYs", [...Buffer.alloc(8), 2]),
		chunk("gAMA", uint(0)), chunk("sBIT", [1, 2, 3, 9]), chunk("cHRM", Buffer.alloc(32, 255)),
		chunk("tIME", Buffer.alloc(7)), chunk("bKGD", [0, 0, 0, 0, 1, 0]),
	]) rejects(before(part));
	for (const bad of ["", "key", "\0text", " leading\0", "a  b\0", "x\0y\0", "a".repeat(80) + "\0"]) {
		rejects(before(chunk("tEXt", bad)));
	}
});

test("palette entries, indices and transparency must fit the header and each other", () => {
	const key = chunk("tRNS", [0, 1, 0, 2, 0, 3]);
	const alpha = chunk("tRNS", [0]);
	const image = (color, ...chunks) => file(header(1, 1, color), ...chunks,
		chunk("IDAT", deflateSync(Buffer.alloc([2, 0, 4, 2, 3, 0, 5][color]))), end);
	for (const bad of [
		image(0, palette), image(4, palette), image(3), image(3, chunk("PLTE")), image(3, chunk("PLTE", [1])),
		image(3, chunk("PLTE", Buffer.alloc(771))), image(3, palette, chunk("bKGD", [3])),
		image(3, alpha, palette), image(3, palette, alpha, alpha), image(3, palette, key), image(3, palette, chunk("tRNS")),
		image(2, key, palette), image(2, alpha), image(2, chunk("tRNS", [0, 0, 1, 0, 0, 0])),
		image(0, chunk("tRNS", [1, 0])), image(4, chunk("tRNS", [0, 1])), image(6, key),
		file(header(1, 1, 3), palette, chunk("IDAT", deflateSync(Buffer.from([0, 3]))), end),
	]) rejects(bad);
});
