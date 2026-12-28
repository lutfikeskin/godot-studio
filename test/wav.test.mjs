import assert from "node:assert/strict";
import { test } from "node:test";
import { validateWav } from "../roam/wav.ts";

// Synthetic PCM bytes only. Never open a decoder or audio device.
const minimal = Buffer.from(
	"524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000",
	"hex",
);
const u16 = (n) => Buffer.from([n, n >>> 8]);
const u32 = (n) => Buffer.from([n, n >>> 8, n >>> 16, n >>> 24]);
function chunk(name, payload = []) {
	const body = Buffer.from(payload, "latin1");
	return Buffer.concat([Buffer.from(name, "latin1"), u32(body.length), body, Buffer.alloc(body.length % 2)]);
}
function riff(...chunks) {
	const wave = Buffer.concat([Buffer.from("WAVE"), ...chunks]);
	return Buffer.concat([Buffer.from("RIFF"), u32(wave.length), wave]);
}
function format({
	code = 1,
	channels = 1,
	sampleRate = 8000,
	bits = 16,
	align = channels * 2,
	byteRate = sampleRate * align,
	extra = [],
} = {}) {
	return chunk(
		"fmt ",
		Buffer.concat([
			u16(code),
			u16(channels),
			u32(sampleRate),
			u32(byteRate),
			u16(align),
			u16(bits),
			Buffer.from(extra),
		]),
	);
}
const fmt = format();
const data = chunk("data", [0, 0]);
const junk = chunk("JUNK", Buffer.alloc(3));
const info = (...fields) => chunk("LIST", Buffer.concat([Buffer.from("INFO"), ...fields]));
const software = chunk("ISFT", "Test\0");
const list = info(software, chunk("ICMT", "Synthetic\0"));

function rejects(bytes) {
	assert.throws(
		() => validateWav(bytes),
		(e) => e instanceof Error && e.message === "Invalid or unsupported WAV.",
	);
}
function accepts(bytes, pcm = Buffer.alloc(2), sampleRate = 8000, channels = 1, offset = 44) {
	const original = Buffer.from(bytes);
	const { pcm: samples, ...metadata } = validateWav(bytes);
	assert.deepEqual(metadata, { sampleRate, channels, frames: pcm.length / (channels * 2), offset });
	assert.ok(Buffer.isBuffer(samples) && samples.equals(pcm));
	assert.ok(original.subarray(offset, offset + pcm.length).equals(samples));
	samples[0] ^= 255;
	assert.ok(bytes.equals(original));
}

test("PCM16 mono and interleaved stereo retain exact sample bytes and count frames, not samples", () => {
	assert.ok(riff(fmt, data).equals(minimal));
	accepts(minimal);
	const pcm = Buffer.concat([u16(0), u16(1), u16(-1), u16(32767), u16(-32768), u16(0)]);
	for (const channels of [1, 2]) {
		for (const sampleRate of [8000, 11025, 24001, 44100, 48000]) {
			for (const extra of [[], [0, 0]]) {
				const file = riff(format({ channels, sampleRate, extra }), chunk("data", pcm));
				accepts(file, pcm, sampleRate, channels, 44 + extra.length);
			}
		}
	}
});

test("the PCM offset is relative to the supplied WAV, ignoring padded metadata before and after data", () => {
	const file = riff(junk, fmt, list, data);
	const view = Buffer.concat([Buffer.alloc(5), file, Buffer.alloc(7)]).subarray(5, -7);
	accepts(view, Buffer.alloc(2), 8000, 1, 44 + junk.length + list.length);
	accepts(riff(fmt, data, list, junk));
	accepts(riff(fmt, junk, data, list), Buffer.alloc(2), 8000, 1, 44 + junk.length);
});

test("five seconds and 128 KiB are inclusive and independent limits", () => {
	const silence = (n) => chunk("data", Buffer.alloc(n));
	accepts(riff(fmt, silence(80000)), Buffer.alloc(80000));
	rejects(riff(fmt, silence(80002)));
	accepts(riff(format({ channels: 2 }), silence(120000)), Buffer.alloc(120000), 8000, 2);
	const fast = format({ sampleRate: 48000 });
	const size = 131_072 - 44;
	accepts(riff(fast, silence(size)), Buffer.alloc(size), 48000);
	rejects(riff(fast, silence(size + 2)));
	rejects(riff(fast, junk, silence(size)));
});

test("wrong input types, signatures, sizes, truncation and trailing bytes fail with one public error", () => {
	const file = riff(junk, fmt, list, data);
	for (const value of [undefined, null, {}, [], "RIFF", new Uint8Array(file)]) rejects(value);
	for (let length = 0; length < file.length; length++) {
		const cut = file.subarray(0, length);
		rejects(cut);
		if (length >= 12) rejects(riff(cut.subarray(12)));
	}
	for (const offset of [0, 8, 12, 36]) {
		const bad = Buffer.from(minimal);
		bad[offset] |= 128;
		rejects(bad);
	}
	for (const marker of ["RIFX", "RF64", "riff"]) rejects(Buffer.concat([Buffer.from(marker), minimal.subarray(4)]));
	for (const offset of [4, 16, 40]) {
		for (const delta of [-1, 1, 2, 0xffffffff]) {
			const bad = Buffer.from(minimal);
			bad.writeUInt32LE(delta === 0xffffffff ? delta : bad.readUInt32LE(offset) + delta, offset);
			rejects(bad);
		}
	}
	rejects(Buffer.concat([minimal, Buffer.alloc(1)]));
	rejects(Buffer.concat([minimal, minimal]));
	for (let n = 1; n < 8; n++) rejects(riff(fmt, data, Buffer.alloc(n)));
});

test("exactly one format before one data chunk; no loops, compressed side data or unknown chunks", () => {
	for (const file of [
		riff(),
		riff(fmt),
		riff(data),
		riff(data, fmt),
		riff(fmt, fmt, data),
		riff(fmt, data, fmt),
		riff(fmt, data, data),
		riff(fmt, junk, data, junk),
		riff(fmt, list, data, info(chunk("INAM", "X\0"))),
	])
		rejects(file);
	for (const name of [
		"smpl",
		"inst",
		"cue ",
		"plst",
		"fact",
		"slnt",
		"bext",
		"wavl",
		"ds64",
		"ID3 ",
		"DATA",
		"xxxx",
	]) {
		rejects(riff(fmt, chunk(name, Buffer.alloc(8)), data));
		rejects(riff(fmt, data, chunk(name)));
	}
});

test("only PCM16 with an exact fmt body, rate, byte rate, channel count and block alignment", () => {
	for (const code of [0, 2, 3, 6, 7, 17, 85, 0xfffe, 0xffff]) rejects(riff(format({ code }), data));
	for (const bits of [0, 8, 12, 24, 32, 64]) rejects(riff(format({ bits }), data));
	for (const channels of [0, 3, 6, 65535]) rejects(riff(format({ channels }), chunk("data", Buffer.alloc(12))));
	for (const sampleRate of [0, 7999, 48001, 0xffffffff]) rejects(riff(format({ sampleRate }), data));
	for (const align of [0, 1, 4, 65535]) {
		rejects(riff(format({ align }), data));
		rejects(riff(format({ align, byteRate: 16000 }), data));
	}
	for (const byteRate of [0, 8000, 15999, 16001, 0xffffffff]) rejects(riff(format({ byteRate }), data));
	for (const extra of [[0], [1, 0], [0, 1], [0, 0, 0], [0, 0, 0, 0], Buffer.alloc(24)]) {
		rejects(riff(format({ extra }), data));
	}
	for (let n = 0; n < 16; n++) rejects(riff(chunk("fmt ", fmt.subarray(8, 8 + n)), data));
});

test("data must contain at least one complete frame with no partial samples or channels", () => {
	for (const channels of [1, 2]) {
		for (let n = 0; n <= 8; n++) {
			if (n && n % (channels * 2) === 0) continue;
			rejects(riff(format({ channels }), chunk("data", Buffer.alloc(n))));
		}
	}
});

test("only bounded zero-filled JUNK and a bounded INFO list of unique plain text fields", () => {
	const fields = ["IART", "ICMT", "ICOP", "ICRD", "IGNR", "INAM", "IPRD", "ISFT"];
	accepts(riff(fmt, data, info(...fields.map((name) => chunk(name, " ~\0")))));
	const padded = (n) => info(chunk("ICMT", "x".repeat(n - 13) + "\0"));
	accepts(riff(fmt, data, padded(4096), chunk("JUNK", Buffer.alloc(4096))));
	for (const metadata of [
		padded(4098),
		chunk("JUNK"),
		chunk("JUNK", [0, 1]),
		chunk("JUNK", Buffer.alloc(4097)),
		chunk("LIST"),
		chunk("LIST", "wavl"),
		chunk("LIST", "adtl"),
		info(),
		info(software, software),
		info(chunk("INFX", "A\0")),
		info(chunk("\xc9SFT", "A\0")),
		info(list),
		info(data),
		info(junk),
		info(software, Buffer.alloc(1)),
		info(Buffer.from("49534654ffffffff", "hex")),
	])
		rejects(riff(fmt, metadata, data));
	for (const value of ["", "\0", "No terminator", "x\0\0", "x\0y\0", "\n\0", "\x7f\0", "\xff\0"]) {
		rejects(riff(fmt, data, info(chunk("INAM", value))));
	}
});

test("odd chunk bodies require exactly one zero pad byte within their enclosing container", () => {
	const badPads = (part) => [
		part.subarray(0, -1),
		Buffer.concat([part.subarray(0, -1), Buffer.of(1)]),
		Buffer.concat([part, Buffer.of(0)]),
	];
	for (const bad of badPads(junk)) {
		rejects(riff(fmt, bad, data));
		rejects(riff(fmt, data, bad));
	}
	for (const bad of badPads(software)) {
		rejects(riff(fmt, info(bad), data));
		rejects(riff(fmt, data, info(bad, chunk("INAM", "X\0"))));
	}
});
