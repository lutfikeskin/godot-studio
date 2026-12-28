// Godot can mount a ZIP directly as --main-pack. Bounded input, no temp files,
// shelling out to Godot, editor imports, third-party tools or project writes.
import { crc32, deflateRawSync } from "node:zlib";

export function pack(files: ReadonlyMap<string, Buffer>): Buffer {
	const body: Buffer[] = [],
		index: Buffer[] = [];
	let offset = 0;
	for (const [key, source] of files) {
		const name = Buffer.from(key, "utf8");
		const data = deflateRawSync(source, { level: 3 });
		const entry = Buffer.alloc(30);
		entry.writeUInt32LE(0x04034b50);
		entry.writeUInt16LE(20, 4);
		entry.writeUInt16LE(0x800, 6); // UTF-8
		entry.writeUInt16LE(8, 8);
		entry.writeUInt16LE(33, 12); // 1980-01-01
		entry.writeUInt32LE(crc32(source), 14);
		entry.writeUInt32LE(data.byteLength, 18);
		entry.writeUInt32LE(source.byteLength, 22);
		entry.writeUInt16LE(name.length, 26);
		body.push(entry, name, data);
		const record = Buffer.alloc(46);
		record.writeUInt32LE(0x02014b50);
		record.writeUInt16LE(20, 4);
		entry.copy(record, 6, 4);
		record.writeUInt32LE(offset, 42);
		index.push(record, name);
		offset += entry.length + name.length + data.length;
	}
	const dir = Buffer.concat(index);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50);
	end.writeUInt16LE(files.size, 8);
	end.writeUInt16LE(files.size, 10);
	end.writeUInt32LE(dir.byteLength, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...body, dir, end]);
}
