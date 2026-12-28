import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { validRgb } from "./trial.ts";

export type EncodedPicture = {
	index: number;
	width: number;
	height: number;
	sha256: string;
	image: { type: "image"; mimeType: "image/png"; data: string };
};

function chunk(name: string, data: Buffer = Buffer.alloc(0)): Buffer {
	const bytes = Buffer.alloc(data.length + 12);
	bytes.writeUInt32BE(data.length);
	bytes.write(name, 4, "ascii");
	data.copy(bytes, 8);
	bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
	return bytes;
}

// Construct a fresh, non-interlaced RGB8 PNG. No client-supplied chunks or metadata.
function png(width: number, height: number, rgb: Buffer): Buffer {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = 2;
	const stride = width * 3;
	const rows = Buffer.alloc((stride + 1) * height);
	for (let y = 0; y < height; y++) {
		// Leave a zero filter byte at the start of each row.
		rgb.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
	}
	return Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(rows, { level: 3 })),
		chunk("IEND"),
	]);
}

const members = ["index", "width", "height", "rgb"] as const;

function captureFields(value: unknown): value is Record<(typeof members)[number], unknown> {
	return (
		value !== null &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		Object.keys(value).length === members.length &&
		members.every((key) => Object.hasOwn(value, key))
	);
}

function dimension(n: unknown): n is number {
	return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 640;
}

function ensure(ok: unknown): asserts ok {
	if (!ok) throw Error("Invalid playtest captures.");
}

// `expected` contains only the requested checks reached by the observation prefix.
export function encodePictures(body: string, expected: readonly number[]): EncodedPicture[] {
	ensure(typeof body === "string" && body.length <= 2_800_000 && Array.isArray(expected) && expected.length <= 3);
	// JSON.parse silently drops duplicate keys. Neither the allowed keys nor RGB
	// strings contain colons, so exactly four member separators per capture are legal.
	const fields = members.length * expected.length;
	ensure(body.split(":", fields + 2).length === fields + 1);
	let captures: unknown;
	try {
		captures = JSON.parse(body);
	} catch {
		throw Error("Invalid playtest captures.");
	}
	ensure(Array.isArray(captures) && captures.length === expected.length);
	return captures.map((capture: unknown, i): EncodedPicture => {
		ensure(captureFields(capture));
		const { index, width, height, rgb } = capture;
		ensure(typeof index === "number" && Number.isInteger(index) && index >= 0 && index <= 23);
		ensure(index === expected[i] && (i === 0 || index > expected[i - 1]));
		ensure(dimension(width) && dimension(height) && width * height <= 230_400);
		// Each pixel is exactly three bytes: four standard base64 characters,
		// never padding, whitespace or URL-safe aliases accepted by Buffer.from.
		const pixels = width * height;
		ensure(validRgb(width, height, rgb));
		const bytes = Buffer.from(rgb, "base64");
		ensure(bytes.length === pixels * 3);
		const file = png(width, height, bytes);
		const data = file.toString("base64");
		ensure(data.length <= 1024 * 1024);
		return {
			index,
			width,
			height,
			sha256: createHash("sha256").update(file).digest("hex"),
			image: { type: "image", mimeType: "image/png", data },
		};
	});
}
