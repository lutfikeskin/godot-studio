import { posix } from "node:path";
import { resourceKey } from "./resource-ids.ts";

const supported = /\.(?:tscn|gd|tres|gdshader|gdshaderinc|png|wav|obj)$/i;

// Project keys are at most 230 characters. Allow redundant path segments
// but bound normalization work even on hostile runs of directory traversals.
const maxLiteral = 4096;

// Consume entire strings, including documentation and quoted examples.
// Keep logical line endings, except inside calls and grouped expressions.
function* tokens(source: string) {
	const scan = /#[^\r\n]*|\\(?:\r\n?|\n)|r?["']|\p{ID_Continue}+|[!<>=+*/%&|^-]=|[^ \t]/gu;
	scan.lastIndex = source.startsWith("\uFEFF") ? 1 : 0;
	let depth = 0;
	for (let m = scan.exec(source); m; m = scan.exec(source)) {
		const word = m[0];
		if (word.startsWith("#") || word.startsWith("\\\n") || word.startsWith("\\\r")) continue;
		if (word === "\r" || word === "\n") {
			if (!depth) yield "\n";
			continue;
		}
		const quote = word.at(-1)!;
		if (quote === '"' || quote === "'") {
			const start = scan.lastIndex - 1;
			const mark = source.startsWith(quote.repeat(3), start) ? quote.repeat(3) : quote;
			const content = start + mark.length;
			let end = content;
			while (end < source.length && !source.startsWith(mark, end)) {
				if (source[end] === "\\") end++;
				end++;
			}
			if (end >= source.length) return;
			scan.lastIndex = end + mark.length;
			const value = end - content <= maxLiteral ? source.slice(content, end) : "";
			yield { value, triple: mark.length === 3 };
			continue;
		}
		if (word === "(" || word === "[" || word === "{") depth++;
		if (word === ")" || word === "]" || word === "}") depth = Math.max(0, depth - 1);
		yield word;
	}
	yield "\n";
}

const loaders = new Set(["load", "load_threaded_request", "load_threaded_get", "load_threaded_get_status"]);
function callName(receiver: string, separator: string, name: string) {
	if (name === "change_scene_to_file") return "load";
	if (separator === ".") return receiver === "ResourceLoader" && loaders.has(name) ? "load" : "";
	return name === "preload" || name === "load" ? name : "";
}

const beforeValue = new Set(["\n", ";", "=", "[", "{", ":", ",", "return", "if", "else", "in", "==", "!=", "&", "^"]);
const afterValue = new Set(["\n", ";", ")", "]", "}", ":", ",", "if", "in", "==", "!="]);
function complete(kind: string, token: string) {
	if (kind === "preload" || kind === "load") return token === ")" || token === ",";
	return afterValue.has(token) || (kind === "extends" && token === ".");
}

// Conservative static inventory for Review: any complete supported res://
// value counts, even in collections, returns and calls we don't recognize.
// Never search prose or evaluate escapes, concatenation or formatting. Only
// known loaders infer relative paths or keep unsupported imports as edges.
// These are inventory keys, not authorization to read any path on disk.
export function* scriptDependencies(owner: string, source: string): Generator<string> {
	let receiver = "",
		separator = "",
		last = "\n",
		opens = 0;
	let pending: { kind: string; path: string; groups: number } | undefined;
	for (const token of tokens(source)) {
		// Only count consecutive grouping parentheses. Don't commit the
		// literal until we see the token outside them: ("a.wav") + suffix
		// is computed, but load(("a.wav")) is a complete first argument.
		if (pending?.groups && token === ")") pending.groups--;
		else if (pending) {
			const { kind, path, groups } = pending;
			pending = undefined;
			if (!groups && typeof token === "string" && complete(kind, token)) {
				// Runtime loads start at the project root, regardless of file type.
				yield resourceKey(kind === "preload" || kind === "extends" ? owner : "", path);
			}
		}
		if (token === "(") {
			opens++;
			continue;
		}
		if (typeof token !== "string") {
			const path = token.value;
			const absolute = path.startsWith("res://");
			const local = absolute ? path.slice(6) : path;
			if (!local.startsWith("/") && !/[:\\\r\n]/.test(local) && posix.extname(local)) {
				const start = beforeValue.has(last);
				const call = opens > 0 && !start && (/^\p{ID_Continue}/u.test(last) || last === ")" || last === "]");
				const value = call || (start && !(last === "\n" && token.triple));
				let kind = "";
				if (last === "extends") kind = "extends";
				else if (value && absolute && supported.test(path)) kind = "value";
				else if (call) kind = callName(receiver, separator, last);
				if (kind) pending = { kind, path, groups: call ? opens - 1 : opens };
			}
		}
		receiver = separator;
		separator = opens ? "(" : last;
		last = typeof token === "string" ? token : "";
		opens = 0;
	}
}
