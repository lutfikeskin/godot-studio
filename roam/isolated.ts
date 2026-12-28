import { randomBytes } from "node:crypto";
import { frameHeaders } from "./assets.ts";

// This HTML contains the same immutable engine for every project, never a path,
// source, token list or project-specific information. Also sandbox at HTTP level.
export function isolatedFrame(loader: string, style: string, start: string) {
	const nonce = randomBytes(24).toString("base64");
	const policy = [
		"default-src 'none'",
		"frame-ancestors 'self'",
		"sandbox allow-scripts",
		`script-src 'nonce-${nonce}' 'wasm-unsafe-eval'`,
		`style-src 'nonce-${nonce}'`,
		"connect-src blob:",
		"worker-src 'none'",
		"img-src data: blob:",
		"base-uri 'none'",
		"form-action 'none'",
	].join("; ");
	// Godot 4.7's PWA check only tests for an API property, but Chromium
	// throws on access inside an opaque sandbox. Never grant same-origin.
	const offline = loader.replaceAll('"serviceWorker"in navigator', "false");
	const body = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Godot Studio</title><style nonce="${nonce}">${style}</style></head><body><canvas id="scene" tabindex="0" aria-label="Godot"></canvas><div id="boot">Godot hazırlanıyor…</div><script nonce="${nonce}">${offline}\n</script><script nonce="${nonce}">${start}\n</script></body></html>`;
	return {
		kind: "html" as const,
		body,
		headers: {
			...frameHeaders,
			"Content-Security-Policy": policy,
			"Permissions-Policy": "camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()",
		},
	};
}
