# arxiv-sync

Keeps a Zotero collection in step with the arXiv papers listed in a BibTeX file.

For every arXiv entry in the `.bib` file (found by `arXiv:<id>`, `arxiv.org/abs/<id>` or the
`10.48550/arXiv.<id>` DOI) it finds the matching Zotero item and then:

| Situation | What it does |
|---|---|
| Not in the library | Creates a `preprint` item (title, authors, abstract, date, arXiv DOI and URL), stores the BibTeX key in *Extra* as `Citation Key: …`, adds it to the collection selected in the left pane, and downloads the arXiv PDF |
| In the library once | Fills an **empty** abstract and attaches the arXiv PDF if the item has no PDF. Existing values are never overwritten |
| In the library more than once | Reports `AMBIG` and changes nothing (merge duplicates yourself in *Duplicate Items*, then run again) |

An item matches when the exact arXiv ID appears in its URL, DOI, archive ID, Extra, call number or
accession number, or else when its title equals the arXiv title after ignoring case, punctuation
and accents (or one is a prefix of the other, at least 20 characters long).

The PDFs come from `https://arxiv.org/pdf/<id>`; Zotero downloads them itself into its data
folder. Abstracts and metadata come from the arXiv API. Papers that are not on arXiv are not
handled. Running it twice is safe: the second run finds everything complete.

## Use it as a plugin (Zotero 7)

1. Download [`dist/arxiv-sync.xpi`](dist/arxiv-sync.xpi) (use the *Download raw file* button; do not open it in the browser).
2. In Zotero: **Tools → Plugins → ⚙ → Install Plugin From File…** and choose the `.xpi`.
3. Select a collection in the left pane, then **Tools → arXiv Sync from BibTeX…**.
4. Choose **Dry run** first, pick your `.bib` file, read the report (shown in a dialog and copied to the clipboard), then run it for real.

The plugin is not signed or listed in a plugin directory. Zotero requires a manifest `update_url`, so it points to [`update.json`](update.json) in this repository; Zotero can then update the plugin from here. `build.sh` regenerates `update.json` (with the `.xpi`'s SHA-256) and refuses to build a manifest that lacks the fields Zotero requires, so commit `dist/arxiv-sync.xpi` and `update.json` together.

## Use it as a paste-in script

1. Open [`arxiv-sync.js`](arxiv-sync.js) and set `BIB_PATH` (absolute path of your `.bib`) in `CONFIG`.
2. Select a collection in Zotero's left pane.
3. **Tools → Developer → Run JavaScript**, tick **Run as async function**, paste the script, Run.
4. Leave `DRY_RUN: true` for the first run; set it to `false` to apply the changes.

Report lines: `WOULD ADD` / `ADDED`, `WOULD FILL` / `FILLED`, `SKIP … complete`, `AMBIG`, `WARN`
(the `.bib` title differs from the arXiv title), `FAIL`, `ERROR`, `MISSING` (only when `ADD_MISSING` is off).

## Development

The logic is in [`src/core.js`](src/core.js), shared by both forms. `build.sh` generates
`arxiv-sync.js`, `dist/arxiv-sync.xpi` and `update.json` from `src/` and `plugin/`; do not edit the generated files.

```
./build.sh                 # rebuild arxiv-sync.js and dist/arxiv-sync.xpi
node test/test_core.js     # offline tests against a mock Zotero
```

The tests cover the matching, the dry run, filling gaps, never overwriting, duplicates and
idempotence. They use a mock of Zotero's API, so the plugin's menu and dialogs (`plugin/bootstrap.js`)
are only checked by installing it.
