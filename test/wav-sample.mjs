// Disposable PCM16 fixture: two independent channels of short, decaying
// noise bursts. No recording, imported audio, or external sample library.
function chunk(id, bytes) {
	const b = Buffer.alloc(8 + bytes.length + (bytes.length % 2));
	b.write(id);
	b.writeUInt32LE(bytes.length, 4);
	bytes.copy(b, 8);
	return b;
}
export const marker = "Fixture-only metadata";
export function cue({ rate = 11025, channels = 2, frames = 22050 } = {}) {
	const fmt = Buffer.alloc(16);
	fmt.writeUInt16LE(1);
	fmt.writeUInt16LE(channels, 2);
	fmt.writeUInt32LE(rate, 4);
	fmt.writeUInt32LE(rate * channels * 2, 8);
	fmt.writeUInt16LE(channels * 2, 12);
	fmt.writeUInt16LE(16, 14);
	const pcm = Buffer.alloc(frames * channels * 2);
	let v = 321;
	for (let i = 0; i < frames; i++) {
		const t = i / frames;
		const envelope =
			Math.exp(-6 * t) +
			(t >= 0.35 ? 0.8 * Math.exp(-11 * (t - 0.35)) : 0) +
			(t > 0.68 ? 0.6 * Math.exp(-16 * (t - 0.68)) : 0);
		for (let c = 0; c < channels; c++) {
			v = (Math.imul(1664525, v) + 1013904223) >>> 0;
			pcm.writeInt16LE(Math.round((v / 4294967296 - 0.5) * 40000 * envelope), 2 * (channels * i + c));
		}
	}
	const info = Buffer.concat([Buffer.from("INFO"), chunk("ICMT", Buffer.from(marker + "\0"))]);
	const wav = chunk(
		"RIFF",
		Buffer.concat([Buffer.from("WAVE"), chunk("fmt ", fmt), chunk("LIST", info), chunk("data", pcm)]),
	);
	return { pcm, wav };
}
