import { createHash } from "node:crypto";
import type { ObjModel } from "./obj.ts";

// Godot 4.7.2 ARRAY_FORMAT_VERTEX | ARRAY_FORMAT_NORMAL: a block of
// float32 triples, then octahedral UNORM16 pairs and four bytes of padding.
function vertexData({ positions, normals }: ObjModel): Buffer {
	if (!positions.length || positions.length % 9 || normals.length !== positions.length)
		throw new Error("Invalid mesh arrays");
	const data = Buffer.alloc(positions.byteLength + (positions.length / 3) * 4 + 4);
	for (let i = 0; i < positions.length; i++) {
		if (!Number.isFinite(positions[i])) throw new Error("Invalid mesh position");
		data.writeFloatLE(positions[i], 4 * i);
	}
	for (let i = 0, offset = positions.byteLength; i < normals.length; i += 3, offset += 4) {
		const x = normals[i],
			y = normals[i + 1],
			z = normals[i + 2];
		const sum = Math.abs(x) + Math.abs(y) + Math.abs(z);
		if (!Number.isFinite(sum) || !sum) throw new Error("Invalid mesh normal");
		let u = x / sum,
			v = y / sum;
		// Fold the lower hemisphere, treating zero as positive at the seam.
		if (z < 0) [u, v] = [(1 - Math.abs(v)) * (x < 0 ? -1 : 1), (1 - Math.abs(u)) * (y < 0 ? -1 : 1)];
		data.writeUInt16LE(Math.floor((u * 0.5 + 0.5) * 65535), offset);
		data.writeUInt16LE(Math.floor((v * 0.5 + 0.5) * 65535), offset + 2);
	}
	return data;
}

function meshBounds({ min, info, positions }: ObjModel): Float32Array {
	const bounds = new Float32Array([...min, ...info.size]);
	if (bounds.length !== 6 || !bounds.every(Number.isFinite) || info.size.some((size) => size < 0))
		throw new Error("Invalid mesh bounds");
	// Godot reconstructs the endpoint in float32. Compare with actual vertices:
	// even a double-precision span can lose a tiny positive maximum. For a short
	// nonnegative extent, advancing its bits once gives the next float32 up.
	const bits = new Uint32Array(bounds.buffer);
	for (let axis = 0; axis < 3; axis++) {
		let max = -Infinity;
		for (let i = axis; i < positions.length; i += 3) max = Math.max(max, positions[i]);
		if (Math.fround(bounds[axis] + bounds[axis + 3]) < max) bits[axis + 3]++;
	}
	return bounds;
}

// Preview map only. The validator has already expanded the triangles in Godot
// winding order. Never copy the source, object name or a native import cache.
export function mountMesh(files: Map<string, Buffer>, key: string, model: ObjModel): void {
	const bounds = meshBounds(model);
	// Format 34359738371 is Godot's versioned surface layout (2^35) plus
	// vertex and normal bits (1 | 2).
	const mesh = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(${bounds.join(", ")}),
"format": 34359738371,
"primitive": 3,
"vertex_count": ${model.positions.length / 3},
"vertex_data": PackedByteArray("${vertexData(model).toString("base64")}")
}]
`;
	const id = createHash("sha256").update(key).digest("hex");
	const path = `.godot/imported/${id}.tres`;
	const remap = `[remap]\nimporter="wavefront_obj"\ntype="Mesh"\npath="res://${path}"\n`;
	files.set(`${key}.import`, Buffer.from(remap));
	files.set(path, Buffer.from(mesh));
}
