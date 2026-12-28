import { build } from "esbuild";

// Pi provides its web controls at runtime; the local demo and renderer lab
// use the same Studio view with Elanor but no Pi runtime, page or account.
export function bundleStudio({ lab = false } = {}) {
	return build({
		entryPoints: [lab ? "lab/page.tsx" : "standalone.tsx"],
		alias: {
			"@earendil-works/pi-roam/v1/web/transcript": "./standalone-host.tsx",
			"@earendil-works/pi-roam/v1/web": "./standalone-host.tsx",
		},
		bundle: true,
		write: !lab,
		minify: true,
		jsx: "automatic",
		outfile: lab ? ".cache/stream/studio.js" : "roam/dist/studio.js",
		define: { "process.env.NODE_ENV": '"production"' },
	});
}
