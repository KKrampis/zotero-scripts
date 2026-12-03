
{
  const collection = Zotero.getActiveZoteroPane().getSelectedCollection();
  if (CONFIG.ADD_MISSING && !collection) {
    return "Select a collection in the left pane first (not 'My Library'), or set ADD_MISSING to false.";
  }
  if (!CONFIG.BIB_PATH || CONFIG.BIB_PATH.startsWith("/path/to")) {
    if (!Object.keys(CONFIG.EXTRA_ENTRIES).length) return "Set BIB_PATH to a real .bib file, or fill EXTRA_ENTRIES.";
  }
  const bibText = (CONFIG.BIB_PATH && !CONFIG.BIB_PATH.startsWith("/path/to"))
    ? await Zotero.File.getContentsAsync(CONFIG.BIB_PATH) : "";
  const res = await arxivSync(Zotero, {
    dryRun: CONFIG.DRY_RUN, bibText, extraEntries: CONFIG.EXTRA_ENTRIES, addMissing: CONFIG.ADD_MISSING,
    fillGaps: CONFIG.FILL_GAPS, pauseMs: CONFIG.PAUSE_MS, collection,
  });
  return res.log.join("\n");
}
