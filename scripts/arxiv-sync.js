// arxiv-sync.js  -  keep a Zotero collection in step with the arXiv papers in a BibTeX file.
//
// Run in Zotero 7:  Tools > Developer > Run JavaScript, tick "Run as async function", paste, Run.
// This code runs with full access to your Zotero library: read it before you run it.
//
// What it does, for every arXiv paper listed in the BibTeX file:
//   * finds the matching Zotero item (exact arXiv ID in a field, else normalized title);
//   * no match   -> ADD_MISSING: creates a preprint item (metadata + abstract from the arXiv API),
//                   puts it in the collection selected in the left pane, and attaches the arXiv PDF;
//   * one match  -> FILL_GAPS: fills an EMPTY abstract and attaches the arXiv PDF if the item has
//                   no PDF. Existing field values are never overwritten;
//   * several matches (e.g. duplicate items) -> reported as AMBIG and left untouched.
// Set DRY_RUN = true (the default) to only report what would happen.

const CONFIG = {
  DRY_RUN: true,
  BIB_PATH: "/path/to/refs.bib",   // absolute path of a .bib file; arXiv entries are used
  EXTRA_ENTRIES: {},               // optional, added to the .bib: { "citekey": ["2502.17424", "Paper title"] }
  ADD_MISSING: true,               // create items that are not in the library
  FILL_GAPS: true,                 // fill empty abstracts and missing PDFs on existing items
  PAUSE_MS: 3000,                  // pause between arXiv requests, as arXiv asks
};

// ---- helpers (pure functions; tested outside Zotero) ----
function normTitle(s) {
  return (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "");   // letters and digits only, so "fine-tuning" == "finetuning"
}
function titlesMatch(a, b) {
  const na = normTitle(a), nb = normTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length < nb.length ? na : nb;
  return shorter.length >= 20 && (na.startsWith(nb) || nb.startsWith(na));
}
function idRegex(id) {
  return new RegExp("(?<![0-9])" + id.replace(".", "\\.") + "(?![0-9])");
}
function bibField(chunk, name) {
  const m = chunk.match(new RegExp("\\b" + name + "\\s*=\\s*\\{"));
  if (!m) return "";
  let i = m.index + m[0].length, depth = 1, s = "";
  while (i < chunk.length) {
    const c = chunk[i];
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) break; }
    s += c; i++;
  }
  return s.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
}
function parseBib(text) {
  const out = {};
  for (const chunk of text.split(/\n(?=@\w+\s*\{)/)) {
    const m = chunk.match(/^@\w+\s*\{\s*([^,\s]+)\s*,/);
    if (!m) continue;
    const idm = chunk.match(/arxiv(?:\.org\/abs\/|\.org\/pdf\/|:\s*)(\d{4}\.\d{4,5})|10\.48550\/arxiv\.(\d{4}\.\d{4,5})/i);
    if (!idm) continue;
    out[m[1]] = [idm[1] || idm[2], bibField(chunk, "title")];
  }
  return out;
}
// ---- end helpers ----

const log = [];
const counts = { skip: 0, add: 0, filled: 0, pdf: 0, ambig: 0, error: 0 };
const zp = Zotero.getActiveZoteroPane();
const collection = zp.getSelectedCollection();
if (CONFIG.ADD_MISSING && !collection) {
  return "Select a collection in the left pane first (not 'My Library'), or set ADD_MISSING to false.";
}
const libraryID = collection ? collection.libraryID : Zotero.Libraries.userLibraryID;
log.push((CONFIG.DRY_RUN ? "DRY RUN. " : "LIVE RUN. ") +
  (CONFIG.ADD_MISSING ? "Target collection: " + collection.name : "No items will be added."));

let entries = {};
if (CONFIG.BIB_PATH && !CONFIG.BIB_PATH.startsWith("/path/to")) {
  entries = parseBib(await Zotero.File.getContentsAsync(CONFIG.BIB_PATH));
}
Object.assign(entries, CONFIG.EXTRA_ENTRIES);
if (!Object.keys(entries).length) return "No arXiv entries: set BIB_PATH to a real .bib file or fill EXTRA_ENTRIES.";
log.push(Object.keys(entries).length + " arXiv entries to check.");

// All regular, non-deleted items of the library, loaded once.
const search = new Zotero.Search();
search.libraryID = libraryID;
search.addCondition("deleted", "false");
for (const t of ["attachment", "note", "annotation"]) search.addCondition("itemType", "isNot", t);
const items = await Zotero.Items.getAsync(await search.search());

function field(item, name) { try { return item.getField(name) || ""; } catch (e) { return ""; } }
function hasId(item, id) {
  const re = idRegex(id);
  return ["url", "DOI", "archiveID", "extra", "callNumber", "accessionNumber"].some(f => re.test(field(item, f)));
}
function hasPdf(item) {
  return Zotero.Items.get(item.getAttachments()).some(a => a.attachmentContentType === "application/pdf");
}

// arXiv metadata (read-only requests), 40 IDs per request.
const DP = (typeof DOMParser !== "undefined") ? DOMParser : Zotero.getMainWindow().DOMParser;
const meta = {};
const allIds = [...new Set(Object.values(entries).map(v => v[0]))];
for (let i = 0; i < allIds.length; i += 40) {
  const url = "https://export.arxiv.org/api/query?max_results=100&id_list=" + allIds.slice(i, i + 40).join(",");
  const r = await Zotero.HTTP.request("GET", url, { responseType: "text" });
  const doc = new DP().parseFromString(r.responseText, "text/xml");
  for (const e of doc.querySelectorAll("entry")) {
    const idm = (e.querySelector("id")?.textContent || "").match(/abs\/(\d{4}\.\d{4,5})/);
    const sum = e.querySelector("summary");
    if (!idm || !sum) continue;
    const clean = s => s.replace(/\s+/g, " ").trim();
    meta[idm[1]] = {
      title: clean(e.querySelector("title").textContent),
      abstract: clean(sum.textContent),
      date: e.querySelector("published").textContent.slice(0, 10),
      authors: [...e.querySelectorAll("author > name")].map(n => clean(n.textContent)),
    };
  }
  if (i + 40 < allIds.length) await Zotero.Promise.delay(CONFIG.PAUSE_MS);
}

async function attachPdf(item, id) {
  await Zotero.Attachments.importFromURL({
    libraryID, url: "https://arxiv.org/pdf/" + id, parentItemID: item.id,
    contentType: "application/pdf", title: "Full Text PDF",
  });
  await Zotero.Promise.delay(CONFIG.PAUSE_MS);
}

for (const [key, [id, bibTitle]] of Object.entries(entries)) {
  const tag = `${key} (${id})`;
  try {
    const m = meta[id];
    if (!m) { log.push(`FAIL    ${tag}: not found on arXiv`); counts.error++; continue; }
    if (bibTitle && !titlesMatch(bibTitle, m.title)) {
      log.push(`WARN    ${tag}: .bib title differs from arXiv title ("${bibTitle.slice(0, 50)}" vs "${m.title.slice(0, 50)}")`);
    }
    let hits = items.filter(it => hasId(it, id));
    if (!hits.length) hits = items.filter(it => titlesMatch(field(it, "title"), m.title) || titlesMatch(field(it, "title"), bibTitle));
    if (hits.length > 1) {
      log.push(`AMBIG   ${tag}: ${hits.length} matching items (${hits.map(h => h.key).join(", ")}), left untouched`);
      counts.ambig++; continue;
    }
    if (hits.length === 0) {
      if (!CONFIG.ADD_MISSING) { log.push(`MISSING ${tag}: not in library`); continue; }
      if (CONFIG.DRY_RUN) { log.push(`WOULD ADD ${tag}: ${m.title.slice(0, 70)}`); counts.add++; continue; }
      const item = new Zotero.Item("preprint");
      item.libraryID = libraryID;
      item.setField("title", m.title);
      item.setField("abstractNote", m.abstract);
      item.setField("date", m.date);
      item.setField("repository", "arXiv");
      item.setField("archiveID", "arXiv:" + id);
      item.setField("DOI", "10.48550/arXiv." + id);
      item.setField("url", "https://arxiv.org/abs/" + id);
      item.setField("extra", "Citation Key: " + key);
      item.setCreators(m.authors.map(n => {
        const p = n.split(" ");
        return { firstName: p.slice(0, -1).join(" "), lastName: p[p.length - 1], creatorType: "author" };
      }));
      item.setCollections([collection.id]);
      await item.saveTx();
      let pdf = "PDF attached";
      try { await attachPdf(item, id); } catch (e) { pdf = "PDF failed: " + e.message; }
      log.push(`ADDED   ${tag}: ${m.title.slice(0, 60)} [${pdf}]`);
      counts.add++; continue;
    }
    // exactly one match
    const item = hits[0];
    const actions = [];
    const canAbstract = Zotero.ItemFields.isValidForType(Zotero.ItemFields.getID("abstractNote"), item.itemTypeID);
    if (CONFIG.FILL_GAPS && canAbstract && !field(item, "abstractNote").trim()) {
      if (!CONFIG.DRY_RUN) { item.setField("abstractNote", m.abstract); await item.saveTx(); }
      actions.push("abstract"); counts.filled++;
    }
    if (CONFIG.FILL_GAPS && !hasPdf(item)) {
      if (!CONFIG.DRY_RUN) {
        try { await attachPdf(item, id); } catch (e) { actions.push("PDF FAILED: " + e.message); }
      }
      actions.push("PDF"); counts.pdf++;
    }
    if (actions.length) log.push(`${CONFIG.DRY_RUN ? "WOULD FILL" : "FILLED  "} ${tag}: ${actions.join(", ")}`);
    else { log.push(`SKIP    ${tag}: complete`); counts.skip++; }
  } catch (err) {
    log.push(`ERROR   ${tag}: ${err.message}`); counts.error++;
  }
}
log.push(`Summary: ${JSON.stringify(counts)}`);
return log.join("\n");
