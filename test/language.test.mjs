import assert from "node:assert/strict";
import { test } from "node:test";
import { hierarchy, rowsFor } from "../roam/hierarchy.ts";
import { studioLanguage } from "../roam/language.ts";
import { quote } from "../roam/protocol.ts";
import { addReference, assetReference, compose, referenceWarning } from "../roam/references.ts";
import { quoteCopy } from "../roam/quote-copy.ts";
import { pngCopy } from "../roam/png-copy.ts";
import { visualCopy } from "../roam/visual-copy.ts";
import { propertiesCopy } from "../roam/properties-copy.ts";
import { studioCopy } from "../roam/studio-copy.ts";
import { libraryCopy } from "../roam/library-copy.ts";
import { permissionCopy } from "../roam/permission-copy.ts";
import { evidenceCopy } from "../roam/evidence-copy.ts";
import { browserCopy } from "../roam/browser-copy.ts";

test("a resolved Pi language beats the device; fall back to English without changing preferences", () => {
	for (const tag of ["tr", "tr-TR", "TR-CY", "tr-Latn-TR", "tr-u-co-search"])
		assert.equal(studioLanguage(tag, ["en"]), "tr");
	for (const tag of ["en", "en-GB", "en-US", "de-DE", "es", "fr", "ko", "invalid_code"])
		assert.equal(studioLanguage(tag, ["tr-TR"]), "en");
	assert.equal(studioLanguage(undefined, ["??", "de", "TR", "en"]), "tr");
	assert.equal(studioLanguage(undefined, ["en-NZ", "tr-TR"]), "en");
	assert.equal(studioLanguage(undefined, ["pt-BR", "ja"]), "en");
	assert.equal(studioLanguage(), "en");
});
test("both catalogs expose matching typed leaves, including UI-only errors and consent prompts", () => {
	function shape(v) {
		if (typeof v !== "object") {
			if (typeof v === "string") assert(v.trim());
			return typeof v;
		}
		return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)]));
	}
	for (const c of [quoteCopy, studioCopy, propertiesCopy, visualCopy, pngCopy, libraryCopy, permissionCopy, evidenceCopy, browserCopy])
		assert.deepEqual(shape(c.en), shape(c.tr));
});
test("normalize Turkish searches but never the matching node name or path", () => {
	const name = "Güneş Işık".normalize("NFD");
	const node = Object.freeze({ id: "12", parent: "", name, path: "/root/" + name, type: "Node2D", script: "" });
	const tree = hierarchy([node]);
	for (const query of ["GÜNEŞ", "ışık", "IŞIK", "işık"]) assert.equal(rowsFor(tree, new Set(), query)[0]?.node, node);
	assert.equal(node.path, "/root/" + name);
});
test("quote labels change only at capture, never the project data or existing text", () => {
	const node = {
		id: "12",
		name: "Güneş",
		path: "/root/Güneş",
		type: "Node2D",
		script: "res://ışık.gd",
		runtimeOnly: true,
		position: [152, 89],
		parent: "",
		links: ["kapı → aç"],
	};
	const scene = { run: "run1", frame: 73, items: [node], resource: "res://Şehir.tscn", truncated: true };
	const asset = { key: "ışık.gd", kind: "script", bytes: 13, sha256: "a".repeat(64) };
	const a = assetReference(asset, scene.run, "tr");
	const b = assetReference(asset, scene.run, "en");
	assert.equal(a.text.split("\n").slice(1, -1).join("\n"), b.text.split("\n").slice(1, -1).join("\n"));
	const prev = Object.freeze([a]);
	const notice = addReference(prev, b);
	assert.match(referenceWarning(notice, "en"), /already/);
	assert.match(referenceWarning(notice, "tr"), /zaten/);
	const en = quote(scene, node, "İlk Oyun", "en");
	const tr = quote(scene, node, "İlk Oyun", "tr");
	for (const text of [en, tr])
		for (const value of ["İlk Oyun", "res://ışık.gd", "/root/Güneş", "kapı → aç", "res://Şehir.tscn"])
			assert(text.includes(value));
	assert.match(en, /Do not use the runtime path as a file target/);
	assert.match(tr, /dosya hedefi olarak kullanma/);
	const pair = addReference(prev, { id: "12", run: scene.run, text: en });
	assert.equal(compose(pair), a.text + "\n\n" + en);
});
