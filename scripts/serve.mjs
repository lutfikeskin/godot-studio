import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { frameFiles, frameHeaders } from "../roam/assets.ts";
const files = {
	...frameFiles,
	"index.html": "text/html",
	"studio.css": "text/css",
	"studio.js": "text/javascript",
};
export function serve(port = 0) {
	const server = createServer(async (req, res) => {
		if (req.headers.host !== "127.0.0.1:" + server.address().port || !["GET", "HEAD"].includes(req.method)) {
			res.writeHead(403).end();
			return;
		}
		const name = req.url === "/" ? "index.html" : req.url.slice(1).split("?")[0];
		if (!Object.hasOwn(files, name)) {
			res.writeHead(404).end();
			return;
		}
		try {
			const data = await readFile(new URL("../roam/dist/" + name, import.meta.url));
			res.writeHead(200, {
				"Content-Type": files[name],
				"Content-Length": data.length,
				...(name === "frame.html" ? frameHeaders : { "Cache-Control": "no-store" }),
			});
			res.end(data);
		} catch {
			res.writeHead(404).end();
		}
	});
	return new Promise((resolve, reject) =>
		server.once("error", reject).listen(port, "127.0.0.1", () => resolve(server)),
	);
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
	const server = await serve(Number(process.env.PORT || 4378));
	console.log("Godot Studio: http://127.0.0.1:" + server.address().port + "/");
}
