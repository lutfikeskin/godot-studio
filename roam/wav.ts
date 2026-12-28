export type WaveInfo = { sampleRate: number; channels: number; frames: number };

function check(ok: boolean): asserts ok {
	if (!ok) throw Error("Invalid or unsupported WAV.");
}

// Chunk sizes exclude the zero byte that pads an odd body to a word boundary.
// Read FourCCs as latin1: Node's ascii decoder masks off malformed high bits.
function* chunks(bytes: Buffer, first: number) {
	for (let offset = first; offset < bytes.length; ) {
		const start = offset + 8;
		check(start <= bytes.length);
		const end = start + bytes.readUInt32LE(offset + 4);
		check(end <= bytes.length);
		if (end % 2) check(end < bytes.length && bytes[end] === 0);
		yield { name: bytes.toString("latin1", offset, offset + 4), body: bytes.subarray(start, end), start };
		offset = end + (end % 2);
	}
}

// Discard a small INFO list of unique, NUL-terminated printable ASCII fields.
const infoFields = new Set(["IART", "ICMT", "ICOP", "ICRD", "IGNR", "INAM", "IPRD", "ISFT"]);
function checkInfo(list: Buffer) {
	check(list.length > 4 && list.length <= 4096 && list.toString("latin1", 0, 4) === "INFO");
	const seen = new Set<string>();
	for (const { name, body } of chunks(list, 4)) {
		check(infoFields.has(name) && !seen.has(name));
		seen.add(name);
		check(body.length >= 2 && body[body.length - 1] === 0);
		check(body.subarray(0, -1).every((byte) => byte >= 32 && byte <= 126));
	}
}

function checkFormat(fmt: Buffer) {
	check(fmt.length === 16 || (fmt.length === 18 && fmt.readUInt16LE(16) === 0));
	check(fmt.readUInt16LE() === 1 && fmt.readUInt16LE(14) === 16);
	const channels = fmt.readUInt16LE(2);
	const sampleRate = fmt.readUInt32LE(4);
	check((channels === 1 || channels === 2) && sampleRate >= 8000 && sampleRate <= 48_000);
	check(fmt.readUInt16LE(12) === channels * 2 && fmt.readUInt32LE(8) === sampleRate * channels * 2);
	return { sampleRate, channels };
}

/** PCM16LE samples only. The offset is relative to the input WAV, not its backing buffer. */
export function validateWav(bytes: Buffer): WaveInfo & { pcm: Buffer; offset: number } {
	check(Buffer.isBuffer(bytes) && bytes.length >= 12 && bytes.length <= 131_072);
	check(bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WAVE");
	check(bytes.readUInt32LE(4) === bytes.length - 8);

	const seen = new Set<string>();
	let format: ReturnType<typeof checkFormat> | undefined;
	let data: Buffer | undefined;
	let offset = 0;
	for (const { name, body, start } of chunks(bytes, 12)) {
		check(!seen.has(name));
		seen.add(name);
		if (name === "fmt ") format = checkFormat(body);
		else if (name === "data") {
			check(format !== undefined);
			data = body;
			offset = start;
		} else if (name === "LIST") checkInfo(body);
		else check(name === "JUNK" && body.length > 0 && body.length <= 4096 && body.every((byte) => byte === 0));
	}
	check(format !== undefined && data !== undefined);
	const { sampleRate, channels } = format;
	const frames = data.length / (channels * 2);
	check(Number.isInteger(frames) && frames >= 1 && frames <= sampleRate * 5);
	return { sampleRate, channels, frames, pcm: Buffer.from(data), offset };
}
