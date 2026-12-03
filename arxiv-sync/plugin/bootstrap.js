// SPDX-License-Identifier: GPL-3.0-or-later
// arXiv Sync, Zotero 7 plugin. Adds "arXiv Sync from BibTeX…" to the Tools menu.
// The work is done by core.js (shared with the paste-in script).

var core = null;
var MENU_ID = "arxiv-sync-menuitem";

function install() {}
function uninstall() {}

async function startup({ rootURI }) {
  await Zotero.initializationPromise;
  const ctx = {};
  Services.scriptloader.loadSubScript(rootURI + "core.js", ctx);
  core = ctx;
  for (const win of Zotero.getMainWindows()) addMenu(win);
}

function shutdown() {
  for (const win of Zotero.getMainWindows()) removeMenu(win);
  core = null;
}

function onMainWindowLoad({ window }) { addMenu(window); }
function onMainWindowUnload({ window }) { removeMenu(window); }

function addMenu(window) {
  const doc = window.document;
  const popup = doc.getElementById("menu_ToolsPopup");
  if (!popup || doc.getElementById(MENU_ID)) return;
  const item = doc.createXULElement("menuitem");
  item.id = MENU_ID;
  item.setAttribute("label", "arXiv Sync from BibTeX…");
  item.addEventListener("command", () => runFromMenu(window));
  popup.appendChild(item);
}

function removeMenu(window) {
  window.document.getElementById(MENU_ID)?.remove();
}

async function runFromMenu(window) {
  const ps = Services.prompt;
  try {
    const collection = window.ZoteroPane.getSelectedCollection();
    const flags = ps.BUTTON_POS_0 * ps.BUTTON_TITLE_IS_STRING + ps.BUTTON_POS_1 * ps.BUTTON_TITLE_IS_STRING +
      ps.BUTTON_POS_2 * ps.BUTTON_TITLE_IS_STRING + ps.BUTTON_POS_0_DEFAULT;
    const where = collection
      ? "New papers will be added to the collection selected in the left pane: " + collection.name + "."
      : "No collection is selected, so papers missing from the library will NOT be added; only empty abstracts and missing PDFs are filled.";
    const choice = ps.confirmEx(window, "arXiv Sync",
      "Check the arXiv papers of a BibTeX file against your library.\n\n" + where +
      "\n\nA dry run only reports what would change.",
      flags, "Dry run", "Run for real", "Cancel", null, {});
    if (choice === 2) return;
    const dryRun = choice === 0;

    const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
    const fp = new FilePicker();
    fp.init(window, "Choose a BibTeX file", fp.modeOpen);
    fp.appendFilter("BibTeX", "*.bib");
    fp.appendFilters(fp.filterAll);
    if ((await fp.show()) !== fp.returnOK) return;
    const bibText = await Zotero.File.getContentsAsync(fp.file);

    const pw = new Zotero.ProgressWindow({ closeOnClick: true });
    pw.changeHeadline("arXiv Sync");
    const line = new pw.ItemProgress(null, dryRun ? "Dry run…" : "Running…");
    pw.show();
    let res;
    try {
      res = await core.arxivSync(Zotero, {
        dryRun, bibText, addMissing: !!collection, fillGaps: true, collection,
        onProgress: msg => { try { line.setText(msg); } catch (e) {} },
      });
    } finally {
      pw.close();
    }
    const text = res.log.join("\n");
    try { Zotero.Utilities.Internal.copyTextToClipboard(text); } catch (e) {}
    const interesting = res.log.filter(l => !l.startsWith("SKIP")).slice(0, 25).join("\n");
    ps.alert(window, "arXiv Sync " + (dryRun ? "(dry run)" : "(done)"),
      interesting + "\n\nThe full report is on the clipboard.");
  } catch (e) {
    ps.alert(window, "arXiv Sync failed", String(e && e.message || e));
  }
}
