# zotero-scripts

Small scripts for [Zotero](https://www.zotero.org/) 7 that run inside Zotero itself
(**Tools → Developer → Run JavaScript**, with "Run as async function" ticked).
They use Zotero's own API, so they never write to the database or the storage folder directly.

> These scripts run with full access to your library. Read a script before you run it,
> and run it with `DRY_RUN: true` first.

## Scripts

### [`scripts/arxiv-sync.js`](scripts/arxiv-sync.js)

Keeps a collection in step with the arXiv papers listed in a BibTeX file.

For every arXiv entry in the `.bib` file it finds the matching Zotero item (exact arXiv ID in a
field, else normalized title) and then:

| Situation | What it does |
|---|---|
| Not in the library | Creates a `preprint` item (title, authors, abstract, date, arXiv DOI and URL), stores the BibTeX key in *Extra* as `Citation Key: …`, adds it to the collection selected in the left pane, and downloads the arXiv PDF |
| In the library once | Fills an **empty** abstract and attaches the arXiv PDF if the item has no PDF. Existing values are never overwritten |
| In the library more than once | Reports `AMBIG` and changes nothing (merge duplicates yourself in *Duplicate Items*) |

Usage:

1. In Zotero, select the collection new papers should go into.
2. Edit `CONFIG` at the top of the script: set `BIB_PATH` to the absolute path of your `.bib` file.
3. Run it with `DRY_RUN: true` and read the report (`WOULD ADD`, `WOULD FILL`, `SKIP`, `AMBIG`, `WARN`).
4. Set `DRY_RUN: false` and run again.

The PDFs come from `https://arxiv.org/pdf/<id>`; Zotero downloads them itself into its data
folder. Abstracts come from the arXiv API (one request per 40 IDs, with a pause between PDF
downloads). Papers that are not on arXiv are not handled.

Running it twice is safe: the second run finds everything complete.
