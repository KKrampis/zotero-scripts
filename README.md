# zotero-scripts

A collection of scripts and small plugins for [Zotero](https://www.zotero.org/) 7. Each tool lives in
its own directory with its own README.

| Directory | What it does |
|---|---|
| [`arxiv-sync/`](arxiv-sync/) | Adds the arXiv papers of a BibTeX file that are missing from your library, and fills empty abstracts and missing PDFs on the ones you already have. Available as a paste-in script and as an installable plugin (`.xpi`). |

## Safety

Everything here runs inside Zotero with full access to your library. Read a script before you run
it, and use the dry-run option first where a tool offers one. The tools use Zotero's own API and
never write to the database or the storage folder directly.

## Adding a tool

Create a new directory with a README, and add a row to the table above.

## License

[GNU General Public License v3.0](LICENSE) (GPL-3.0-or-later).
