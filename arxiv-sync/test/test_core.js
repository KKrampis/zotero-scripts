// SPDX-License-Identifier: GPL-3.0-or-later
// Offline tests of src/core.js against a mock Zotero. Run: node test/test_core.js
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname + "/../src/core.js", "utf8"), ctx);   // like loadSubScript
const { arxivSync, parseBib, parseArxivAtom, titlesMatch, normTitle } = ctx;

// ---- pure helpers
assert(titlesMatch("Narrow finetuning can produce", "Narrow fine-tuning can produce"));
assert(!titlesMatch("Simulators", "Persona Vectors"));
assert(!titlesMatch("Attention", "Attention is all you need"));   // short titles must match exactly
const bib = `@misc{a_2025,\n  title={{Emergent {LLM} Thing}},\n  note={arXiv:2502.17424}\n}\n@misc{b_2026,\n  title={Blog post},\n  howpublished={\\url{https://example.org}}\n}\n@article{c_2026,\n  title={Other},\n  doi={10.48550/arXiv.2601.10387}\n}`;
assert.deepStrictEqual(JSON.parse(JSON.stringify(parseBib(bib))), { a_2025: ["2502.17424", "Emergent LLM Thing"], c_2026: ["2601.10387", "Other"] });
const ATOM = (id, title, abs) => `<entry><id>http://arxiv.org/abs/${id}v2</id><published>2025-02-24T10:00:00Z</published><title>${title}</title><summary>${abs}</summary><author><name>Jan Betley</name></author><author><name>Owain Evans</name></author></entry>`;
const atom = parseArxivAtom("<feed>" + ATOM("2502.17424", "Emergent  Misalignment &amp; More", "An abstract\n with &lt;b&gt; text.") + "</feed>");
assert.strictEqual(atom["2502.17424"].title, "Emergent Misalignment & More");
assert.strictEqual(atom["2502.17424"].abstract, "An abstract with <b> text.");
assert.deepStrictEqual(Array.from(atom["2502.17424"].authors), ["Jan Betley", "Owain Evans"]);

// ---- mock Zotero
function makeZotero(libraryItems, feedXml) {
  const byId = {}; let nextId = 100; const calls = { pdf: [], saved: [] };
  class Item {
    constructor(type, fields = {}, pdf = false) {
      this.itemType = type; this.fields = { ...fields }; this.id = nextId++; this.key = "K" + this.id; this.itemTypeID = 1;
      this.attachments = []; this.deleted = false; byId[this.id] = this;
      if (pdf) this.attachments.push(this.id + 1000), byId[this.id + 1000] = { attachmentContentType: "application/pdf" };
    }
    getField(n) { return this.fields[n] || ""; }
    setField(n, v) { this.fields[n] = v; }
    setCreators(c) { this.creators = c; }
    setCollections(c) { this.collections = c; }
    getAttachments() { return this.attachments; }
    async saveTx() { calls.saved.push(this.key); if (!libraryItems.includes(this)) libraryItems.push(this); }
  }
  const Z = {
    Item, calls, byId,
    Libraries: { userLibraryID: 1 },
    Search: class { addCondition() {} async search() { return libraryItems.filter(i => !i.deleted).map(i => i.id); } },
    Items: { getAsync: async ids => ids.map(i => byId[i]), get: ids => ids.map(i => byId[i]) },
    ItemFields: { getID: n => n, isValidForType: () => true },
    HTTP: { request: async () => ({ responseText: feedXml }) },
    Attachments: { importFromURL: async o => { calls.pdf.push(o.url); const p = byId[o.parentItemID]; p.attachments.push(5000 + calls.pdf.length); byId[5000 + calls.pdf.length] = { attachmentContentType: "application/pdf" }; } },
    Promise: { delay: async () => {} },
  };
  return { Z, Item };
}
(async () => {
  const feed = "<feed>" + ATOM("2502.17424", "Emergent Misalignment", "abs A") + ATOM("2507.21509", "Persona Vectors Monitoring Controlling", "abs B") +
    ATOM("2506.19823", "Persona Features Control Emergent Misalignment", "abs C") + ATOM("2601.10387", "The Assistant Axis Situating", "abs D") + "</feed>";
  const bibText = ["a_2025|2502.17424|Emergent Misalignment", "b_2025|2507.21509|Persona Vectors Monitoring Controlling", "c_2025|2506.19823|Persona Features Control Emergent Misalignment", "d_2026|2601.10387|The Assistant Axis Situating"]
    .map(s => { const [k, i, t] = s.split("|"); return `@misc{${k},\n title={${t}},\n note={arXiv:${i}}\n}`; }).join("\n");
  const build = () => {
    const items = []; const { Z, Item } = makeZotero(items, feed);
    items.push(new Item("preprint", { title: "Emergent Misalignment", url: "https://arxiv.org/abs/2502.17424" }));       // dup 1 (ambiguous)
    items.push(new Item("preprint", { title: "Emergent Misalignment", archiveID: "arXiv:2502.17424v2" }));              // dup 2
    items.push(new Item("journalArticle", { title: "Persona vectors: monitoring, controlling", abstractNote: "KEEP ME" }, true)); // title-only match; complete
    items.push(new Item("preprint", { title: "Persona Features Control Emergent Misalignment", url: "https://arxiv.org/abs/2506.19823" }, false)); // missing abstract+pdf
    return { Z, items };
  };
  const collection = { id: 7, name: "Persona", libraryID: 1 };

  // dry run changes nothing
  let { Z, items } = build();
  let r = await arxivSync(Z, { dryRun: true, bibText, collection });
  assert.strictEqual(Z.calls.saved.length + Z.calls.pdf.length, 0, "dry run must not write");
  assert(r.log.some(l => l.startsWith("AMBIG   a_2025")));
  assert(r.log.some(l => l.startsWith("WOULD FILL c_2025") && l.includes("abstract, PDF")));
  assert(r.log.some(l => l.startsWith("WOULD ADD d_2026")));
  assert(r.log.some(l => l.startsWith("SKIP    b_2025")), "title-only match with abstract and PDF is complete");
  assert.strictEqual(items[2].getField("abstractNote"), "KEEP ME");

  // live run
  ({ Z, items } = build());
  r = await arxivSync(Z, { dryRun: false, bibText, collection });
  assert.strictEqual(items[3].getField("abstractNote"), "abs C", "empty abstract filled");
  assert.strictEqual(items[2].getField("abstractNote"), "KEEP ME", "existing abstract kept");
  assert.strictEqual(items[0].getField("abstractNote"), "", "ambiguous untouched");
  const added = items.find(i => i.getField("extra") === "Citation Key: d_2026");
  assert(added && added.collections[0] === 7 && added.getField("DOI") === "10.48550/arXiv.2601.10387" && added.creators.length === 2, "new item created");
  assert.deepStrictEqual(Z.calls.pdf.sort(), ["https://arxiv.org/pdf/2506.19823", "https://arxiv.org/pdf/2601.10387"]);
  // second live run is a no-op
  Z.calls.pdf.length = 0; Z.calls.saved.length = 0;
  r = await arxivSync(Z, { dryRun: false, bibText, collection });
  assert.strictEqual(Z.calls.pdf.length + Z.calls.saved.length, 0, "idempotent");
  // addMissing without a collection is refused
  await assert.rejects(() => arxivSync(Z, { dryRun: true, bibText, addMissing: true, collection: null }));
  console.log("all tests passed");
})().catch(e => { console.error(e); process.exit(1); });
