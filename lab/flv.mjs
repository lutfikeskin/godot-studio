// FFmpeg's FLV muxer supplies length-prefixed AVC access units, including one
// avcC header. Do not delay a frame to wait for the next NAL or network packet.
export class FrameReader {
	#data = Buffer.alloc(0);
	#header = false;
	append(bytes, onFrame) {
		this.#data = this.#data.length ? Buffer.concat([this.#data, bytes]) : bytes;
		if (!this.#header) {
			if (this.#data.length < 13) return;
			if (this.#data.toString("ascii", 0, 3) !== "FLV" || this.#data.readUInt32BE(5) !== 9)
				throw Error("Unknown mux header");
			this.#data = this.#data.subarray(13);
			this.#header = true;
		}
		while (this.#data.length >= 15) {
			const buf = this.#data;
			const size = buf.readUIntBE(1, 3);
			if (size > 4 * 1024 * 1024) throw Error("Oversize AVC access unit");
			if (buf.length < size + 15) return;
			if (buf.readUInt32BE(11 + size) !== size + 11) throw Error("Damaged mux tag");
			this.#data = buf.subarray(15 + size);
			if (buf[0] !== 9) continue;
			if (size < 5 || (buf[11] & 15) !== 7) throw Error("Not AVC");
			if (buf[12] === 2) continue;
			if (buf[12] > 1 || buf.readUIntBE(13, 3) !== 0) throw Error("Unexpected reordering");
			const kind = buf[12] === 0 ? 0 : buf[11] >> 4 === 1 ? 1 : 2;
			const timestamp = buf.readUIntBE(4, 3) + buf[7] * 0x1000000;
			// 1 byte kind, 4 byte PTS in ms, avcC or AVCC sample
			const message = buf.subarray(11, 11 + size);
			message[0] = kind;
			message.writeUInt32BE(timestamp, 1);
			onFrame(message);
		}
	}
}
