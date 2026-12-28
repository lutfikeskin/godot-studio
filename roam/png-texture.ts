import { createHash } from "node:crypto";

// Preview map only. The caller supplies a scanned, project-relative key and a
// validated, regenerated RGB8/RGBA8 PNG, never source bytes or an editor cache.
export function mountTexture(
	files: Map<string, Buffer>,
	key: string,
	texture: { width: number; height: number; png: Buffer },
): void {
	const { width, height, png } = texture;
	// Godot 4.7.2 CompressedTexture2D (GST2 v1), one lossless image. Leave
	// flags, reserved fields and mipmap count zero; no GPU-specific encoding.
	const header = Buffer.alloc(60);
	header.write("GST2");
	header.writeUInt32LE(1, 4);
	header.writeUInt32LE(width, 8);
	header.writeUInt32LE(height, 12);
	header.writeInt32LE(-1, 20); // No mipmap limit.
	header.writeUInt32LE(1, 36); // DATA_FORMAT_PNG
	header.writeUInt16LE(width, 40);
	header.writeUInt16LE(height, 42);
	header.writeUInt32LE(png[25] === 6 ? 5 : 4, 48); // IHDR color type → Image.FORMAT_RGBA8 or RGB8.
	// Godot counts a four-byte codec tag *before* the complete PNG signature.
	header.writeUInt32LE(4 + png.length, 52);
	header.write("PNG ", 56);

	// Only the lookup key contains the filename, never the remap text.
	const id = createHash("sha256").update(key).digest("hex");
	const path = `.godot/imported/${id}.ctex`;
	const remap = `[remap]\nimporter="texture"\ntype="CompressedTexture2D"\npath="res://${path}"\n`;
	files.set(`${key}.import`, Buffer.from(remap));
	files.set(path, Buffer.concat([header, png]));
}
