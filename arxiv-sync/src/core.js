// SPDX-License-Identifier: GPL-3.0-or-later
// arXiv Sync, shared core. Used by the paste-in script (arxiv-sync.js) and by the plugin (arxiv-sync.xpi).
// Do not edit the generated arxiv-sync.js; edit this file and run build.sh.

// ---- helpers (pure functions, tested outside Zotero) ----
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
function cleanSpace(s) { return s.replace(/\s+/g, " ").trim(); }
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
  return cleanSpace(s.replace(/[{}]/g, ""));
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
function decodeXml(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
}
// Parses the Atom feed of the arXiv API into { "<id>": {title, abstract, date, authors} }.
function parseArxivAtom(xml) {
  const out = {};
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const idm = e.match(/<id>[^<]*abs\/(\d{4}\.\d{4,5})(?:v\d+)?<\/id>/);
    const sum = e.match(/<summary>([\s\S]*?)<\/summary>/);
    const title = e.match(/<title>([\s\S]*?)<\/title>/);
    const pub = e.match(/<published>([^<]*)<\/published>/);
    if (!idm || !sum || !title || !pub) continue;
    out[idm[1]] = {
      title: cleanSpace(decodeXml(title[1])),
      abstract: cleanSpace(decodeXml(sum[1])),
      date: pub[1].slice(0, 10),
      authors: [...e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map(a => cleanSpace(decodeXml(a[1]))),
    };
  }
  return out;
}
// ---- end helpers ----

// opts: dryRun, bibText, extraEntries, addMissing, fillGaps, pauseMs, collection (Zotero.Collection or null),
//       onProgress(message). Returns { log: [lines], counts }.
async function arxivSync(Zotero, opts) {
  const { dryRun = true, bibText = "", extraEntries = {}, addMissing = true, fillGaps = true,
          pauseMs = 3000, collection = null, onProgress = () => {} } = opts;
  const log = [];
  const counts = { skip: 0, add: 0, filled: 0, pdf: 0, ambig: 0, error: 0 };
  if (addMissing && !collection) throw new Error("Adding missing papers needs a target collection.");
  const libraryID = collection ? collection.libraryID : Zotero.Libraries.userLibraryID;
  log.push((dryRun ? "DRY RUN. " : "LIVE RUN. ") + (addMissing ? "Target collection: " + collection.name : "No items will be added."));

  const entries = Object.assign(parseBib(bibText), extraEntries);
  const keys = Object.keys(entries);
  if (!keys.length) { log.push("No arXiv entries found in the BibTeX file."); return { log, counts }; }
  log.push(keys.length + " arXiv entries to check.");

  // All regular, non-deleted items of the library, loaded once.
  const search = new Zotero.Search();
  search.libraryID = libraryID;
  search.addCondition("deleted", "false");
  for (const t of ["attachment", "note", "annotation"]) search.addCondition("itemType", "isNot", t);
  const items = await Zotero.Items.getAsync(await search.search());

  const field = (item, name) => { try { return item.getField(name) || ""; } catch (e) { return ""; } };
  const hasId = (item, id) => {
    const re = idRegex(id);
    return ["url", "DOI", "archiveID", "extra", "callNumber", "accessionNumber"].some(f => re.test(field(item, f)));
  };
  const hasPdf = item => Zotero.Items.get(item.getAttachments()).some(a => a.attachmentContentType === "application/pdf");

  // arXiv metadata (read-only requests), 40 IDs per request.
  onProgress("Fetching arXiv metadata…");
  const meta = {};
  const allIds = [...new Set(Object.values(entries).map(v => v[0]))];
  for (let i = 0; i < allIds.length; i += 40) {
    const url = "https://export.arxiv.org/api/query?max_results=100&id_list=" + allIds.slice(i, i + 40).join(",");
    const r = await Zotero.HTTP.request("GET", url, { responseType: "text" });
    Object.assign(meta, parseArxivAtom(r.responseText));
    if (i + 40 < allIds.length) await Zotero.Promise.delay(pauseMs);
  }

  const attachPdf = async (item, id) => {
    await Zotero.Attachments.importFromURL({
      libraryID, url: "https://arxiv.org/pdf/" + id, parentItemID: item.id,
      contentType: "application/pdf", title: "Full Text PDF",
    });
    await Zotero.Promise.delay(pauseMs);
  };

  let n = 0;
  for (const [key, [id, bibTitle]] of Object.entries(entries)) {
    const tag = `${key} (${id})`;
    onProgress(`${++n}/${keys.length} ${key}`);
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
        if (!addMissing) { log.push(`MISSING ${tag}: not in library`); continue; }
        if (dryRun) { log.push(`WOULD ADD ${tag}: ${m.title.slice(0, 70)}`); counts.add++; continue; }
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
        item.setCreators(m.authors.map(a => {
          const p = a.split(" ");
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
      if (fillGaps && canAbstract && !field(item, "abstractNote").trim()) {
        if (!dryRun) { item.setField("abstractNote", m.abstract); await item.saveTx(); }
        actions.push("abstract"); counts.filled++;
      }
      if (fillGaps && !hasPdf(item)) {
        if (!dryRun) {
          try { await attachPdf(item, id); } catch (e) { actions.push("PDF FAILED: " + e.message); }
        }
        actions.push("PDF"); counts.pdf++;
      }
      if (actions.length) log.push(`${dryRun ? "WOULD FILL" : "FILLED  "} ${tag}: ${actions.join(", ")}`);
      else { log.push(`SKIP    ${tag}: complete`); counts.skip++; }
    } catch (err) {
      log.push(`ERROR   ${tag}: ${err.message}`); counts.error++;
    }
  }
  log.push(`Summary: ${JSON.stringify(counts)}`);
  return { log, counts };
}
