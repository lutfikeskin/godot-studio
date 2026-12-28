// Original faceted crystal: a point, two rings and an octagonal cap.
// This private source label must not appear in regenerated Web resources.
export const marker = "Synthetic crystal, local source only";
export const key = "Crystal.obj";
export function crystal() {
	const lines = ["# " + marker, "o Crystal", "v 0 -0.75 0"];
	for (const [radius, y] of [
		[0.75, 0.25],
		[0.45, 0.625],
	]) {
		for (let i = 0; i < 8; i++) {
			const a = (i * Math.PI) / 4;
			lines.push("v " + (radius * Math.cos(a)).toFixed(4) + " " + y + " " + (radius * Math.sin(a)).toFixed(4));
		}
	}
	lines.push("v 0 0.625 0", "s off");
	for (let i = 0; i < 8; i++) {
		const a = 2 + i,
			b = 2 + ((i + 1) % 8);
		lines.push(`f 1 ${a} ${b}`, `f ${a} ${a + 8} ${b}`, `f ${a + 8} ${b + 8} ${b}`, `f 18 ${b + 8} ${a + 8}`);
	}
	return Buffer.from(lines.join("\r\n") + "\r\n");
}
