import assert from "node:assert/strict";
export async function drive(page, reps) {
	const checks = await page.evaluate(() => window.clickStudy());
	const pos = await page.locator("iframe").boundingBox();
	const rows = [];
	const seen = new Map();
	// Alternate warm and measured selections; equal numbers in each direction.
	for (const total of [2000, 10000]) {
		for (const op of total === 2000 ? ["full", "jump", "jump", "full"] : ["jump", "jump"]) {
			await page.evaluate((params) => window.setMethod(params), { total, op });
			for (let i = -2; i < reps; i++) {
				const x = i & 1 ? 440 : 200;
				await page.mouse.move(pos.x + 2 + x, pos.y + 182);
				await page.waitForTimeout(36);
				await page.mouse.click(pos.x + 2 + x, pos.y + 182);
				const result = await page.evaluate(() => window.nextClick());
				assert.equal(result.path, "/root/StudyScene/" + (x === 440 ? "Right" : "Left"));
				assert.deepEqual(result.position, [x, 180]);
				assert.equal(result.count, 2);
				assert.equal(result.total, total - 5);
				const key = total + ":" + result.path;
				if (seen.has(key)) assert.equal(seen.get(key), result.id);
				seen.set(key, result.id);
				if (i >= 0) rows.push({ ...result, children: result.total, total, op });
			}
		}
	}
	const gpuCheck = async () => ({
		secure: isSecureContext,
		api: !!navigator.gpu,
		adapter: !!(await navigator.gpu?.requestAdapter()),
	});
	const webgpu = { host: await page.evaluate(gpuCheck), frame: await page.frames()[1].evaluate(gpuCheck) };
	console.log("WebGPU feature check (independent of Godot)", webgpu);
	return { checks, webgpu, rows };
}
export function aggregate(rows, reps) {
	const output = {};
	for (const key of ["2000/full", "2000/jump", "10000/jump"]) {
		const matches = rows.filter((r) => r.total + "/" + r.op === key);
		assert.equal(matches.length, reps * 2);
		const stats = {};
		for (const field of ["domMs", "arrivalMs", "reactMs", "rows"]) {
			const values = matches.map((r) => r[field]).sort((a, b) => a - b);
			stats[field] = [0.5, 0.95, 1].map((q) => +values[Math.ceil(q * values.length) - 1].toFixed(3));
		}
		console.log(key, stats);
		output[key] = stats;
	}
	return output;
}
