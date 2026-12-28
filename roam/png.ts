import { crc32, deflateSync, inflateSync } from "node:zlib";

const signature = Buffer.from("89504e470d0a1a0a", "hex");
const invalid = "Invalid or unsupported PNG.";

function check(ok: boolean): asserts ok {
	if (!ok) throw Error(invalid);
}

function chunks(data: Buffer) {
	check(Buffer.isBuffer(data) && data.length <= 131_072 && data.subarray(0, 8).equals(signature));
	const result: { name: string; body: Buffer }[] = [];
	for (let offset = 8; offset < data.length; ) {
		check(result.length < 128 && offset + 12 <= data.length);
		const start = offset + 8;
		const end = start + data.readUInt32BE(offset);
		check(end + 4 <= data.length && crc32(data.subarray(offset + 4, end)) === data.readUInt32BE(end));
		// Unlike Node's "ascii", latin1 doesn't mask off high bits in a malformed chunk name.
		result.push({ name: data.toString("latin1", offset + 4, start), body: data.subarray(start, end) });
		offset = end + 4;
	}
	return result;
}

function checkText(body: Buffer) {
	const end = body.indexOf(0);
	check(end >= 1 && end <= 79 && body.indexOf(0, end + 1) === -1);
	const keyword = body.toString("latin1", 0, end);
	check(/^[\x20-\x7e\xa1-\xff]+$/.test(keyword) && !/^ | {2}| $/.test(keyword));
}

// Allow a small set of common metadata, only to discard it. No opaque, compressed
// or unknown chunks (including animation); only IDAT is inflated.
function checkMetadata(name: string, body: Buffer, channels: number, indexed: boolean, palette?: Buffer) {
	if (name === "pHYs") {
		check(
			body.length === 9 && body.readUInt32BE() <= 0x7fffffff && body.readUInt32BE(4) <= 0x7fffffff && body[8] <= 1,
		);
	} else if (name === "bKGD") {
		if (indexed) check(palette !== undefined && body.length === 1 && body[0] * 3 < palette.length);
		else checkSamples(body, channels <= 2 ? 1 : 3);
	} else {
		check(!palette);
		switch (name) {
			case "sRGB":
				check(body.length === 1 && body[0] <= 3);
				break;
			case "sBIT":
				check(body.length === (indexed ? 3 : channels) && body.every((n) => n >= 1 && n <= 8));
				break;
			case "gAMA":
				check(body.length === 4 && body.readUInt32BE() > 0 && body.readUInt32BE() <= 0x7fffffff);
				break;
			case "cHRM":
				check(body.length === 32);
				for (let i = 0; i < 32; i += 8) check(body.readUInt32BE(i) + body.readUInt32BE(i + 4) <= 100_000);
				break;
			default:
				throw Error(invalid);
		}
	}
}

// Even in 8-bit PNGs, tRNS color keys and bKGD samples are stored as 16-bit integers.
function checkSamples(body: Buffer, count: number) {
	check(body.length === count * 2);
	for (let i = 0; i < body.length; i += 2) check(body[i] === 0);
}

function parse(data: Buffer) {
	const parts = chunks(data);
	const first = parts.shift();
	const last = parts.pop();
	check(first?.name === "IHDR" && first.body.length === 13);
	check(last?.name === "IEND" && last.body.length === 0);
	const h = first.body;
	const width = h.readUInt32BE();
	const height = h.readUInt32BE(4);
	check(width >= 1 && width <= 512 && height >= 1 && height <= 512);
	const color = h[9];
	const channels = [1, 0, 3, 1, 2, 0, 4][color];
	check(h[8] === 8 && channels > 0 && h[10] === 0 && h[11] === 0 && h[12] === 0);

	const seen = new Set<string>();
	const idat: Buffer[] = [];
	let palette: Buffer | undefined;
	let transparency: Buffer | undefined;
	for (const [i, { name, body }] of parts.entries()) {
		if (name === "IDAT") {
			check(!idat.length || parts[i - 1].name === "IDAT");
			idat.push(body);
			continue;
		}
		if (name === "tEXt") {
			checkText(body);
			continue;
		}
		check(!seen.has(name));
		seen.add(name);
		if (name === "tIME") {
			check(body.length === 7 && body[2] >= 1 && body[2] <= 12 && body[3] >= 1 && body[3] <= 31);
			check(body[4] <= 23 && body[5] <= 59 && body[6] <= 60);
			continue;
		}
		check(idat.length === 0);
		if (name === "PLTE") {
			check((color === 2 || color === 3 || color === 6) && !transparency && !seen.has("bKGD"));
			check(body.length > 0 && body.length <= 768 && body.length % 3 === 0);
			palette = body;
		} else if (name === "tRNS") {
			if (color === 3) check(palette !== undefined && body.length > 0 && body.length <= palette.length / 3);
			else {
				check(color === 0 || color === 2);
				checkSamples(body, channels);
			}
			transparency = body;
		} else {
			checkMetadata(name, body, channels, color === 3, palette);
		}
	}
	check(idat.length > 0 && (color !== 3 || palette !== undefined));
	// RGB/RGBA PLTE is merely a suggested palette, never pixel data.
	return {
		width,
		height,
		channels,
		palette: color === 3 ? palette : undefined,
		transparency,
		stream: Buffer.concat(idat),
	};
}

function inflate(stream: Buffer, size: number) {
	try {
		// @types/node 22 lacks the info:true overload. bytesWritten counts input
		// consumed, so a second stream or junk after the Adler-32 is not ignored.
		const { buffer, engine } = inflateSync(stream, { info: true, maxOutputLength: size }) as unknown as {
			buffer: Buffer;
			engine: { bytesWritten: number };
		};
		check(buffer.length === size && engine.bytesWritten === stream.length);
		return buffer;
	} catch {
		throw Error(invalid);
	}
}

function paeth(left: number, up: number, corner: number) {
	const p = left + up - corner;
	const a = Math.abs(p - left);
	const b = Math.abs(p - up);
	const c = Math.abs(p - corner);
	return a <= b && a <= c ? left : b <= c ? up : corner;
}

// Reverse all five PNG filters in place. Buffer assignments wrap modulo 256.
function unfilter(rows: Buffer, stride: number, channels: number) {
	for (let row = 0; row < rows.length; row += stride) {
		const filter = rows[row];
		check(filter <= 4);
		if (!filter) continue;
		rows[row] = 0;
		for (let i = row + 1; i < row + stride; i++) {
			const left = i > row + channels ? rows[i - channels] : 0;
			const up = row ? rows[i - stride] : 0;
			if (filter === 1) rows[i] += left;
			else if (filter === 2) rows[i] += up;
			else if (filter === 3) rows[i] += (left + up) >> 1;
			else rows[i] += paeth(left, up, row && i > row + channels ? rows[i - stride - channels] : 0);
		}
	}
}

function rgba({ width, height, channels, palette, transparency, stream }: ReturnType<typeof parse>) {
	const stride = width * channels + 1;
	const rows = inflate(stream, stride * height);
	unfilter(rows, stride, channels);
	if (channels === 4) return rows;
	const result = Buffer.alloc((width * 4 + 1) * height);
	let target = 0;
	for (let row = 0; row < rows.length; row += stride) {
		target++; // filter None
		for (let i = row + 1; i < row + stride; i += channels) {
			const value = rows[i];
			if (palette) {
				check(value * 3 < palette.length);
				result[target] = palette[value * 3];
				result[target + 1] = palette[value * 3 + 1];
				result[target + 2] = palette[value * 3 + 2];
				result[target + 3] = transparency?.[value] ?? 255;
			} else if (channels === 3) {
				result[target] = value;
				result[target + 1] = rows[i + 1];
				result[target + 2] = rows[i + 2];
				const clear =
					transparency?.[1] === value && transparency[3] === rows[i + 1] && transparency[5] === rows[i + 2];
				result[target + 3] = clear ? 0 : 255;
			} else {
				result[target] = result[target + 1] = result[target + 2] = value;
				result[target + 3] = channels === 2 ? rows[i + 1] : transparency?.[1] === value ? 0 : 255;
			}
			target += 4;
		}
	}
	return result;
}

function chunk(name: string, body: Buffer) {
	const bytes = Buffer.alloc(12 + body.length);
	bytes.writeUInt32BE(body.length);
	bytes.write(name, 4, "ascii");
	body.copy(bytes, 8);
	bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
	return bytes;
}

/**
 * Static, non-interlaced 8-bit PNGs only. Preserve unpremultiplied sample values
 * (including RGB under transparent pixels), not profiles or other metadata.
 * The fresh, filter-zero RGBA8 PNG is for preview only, never source or ZIP.
 */
export function validatePng(data: Buffer): { width: number; height: number; png: Buffer } {
	const image = parse(data);
	const { width, height } = image;
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = 6;
	const png = Buffer.concat([
		signature,
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(rgba(image), { level: 3 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
	return { width, height, png };
}
