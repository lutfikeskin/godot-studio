import { createHash } from "node:crypto";

// Preview map only. The caller supplies a scanned, project-relative key and
// validated interleaved PCM16LE samples, never a RIFF file or an editor cache.
export function mountStream(
	files: Map<string, Buffer>,
	key: string,
	wav: { sampleRate: number; channels: number; frames: number; pcm: Buffer },
): void {
	const { sampleRate, channels, pcm } = wav;
	// Godot 4.7.2 text resource, AudioStreamWAV.FORMAT_16_BITS. The stream
	// derives its frame count from the data size and channel count.
	const stream = `[gd_resource type="AudioStreamWAV" format=4]

[resource]
format = 1
mix_rate = ${sampleRate}
stereo = ${channels === 2}
data = PackedByteArray("${pcm.toString("base64")}")
`;
	// Only the lookup key contains the filename, never the resource or remap text.
	const id = createHash("sha256").update(key).digest("hex");
	const path = `.godot/imported/${id}.tres`;
	const remap = `[remap]\nimporter="wav"\ntype="AudioStreamWAV"\npath="res://${path}"\n`;
	files.set(`${key}.import`, Buffer.from(remap));
	files.set(path, Buffer.from(stream));
}
