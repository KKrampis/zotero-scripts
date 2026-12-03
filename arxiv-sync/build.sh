#!/usr/bin/env bash
# Builds arxiv-sync.js (paste-in script) and dist/arxiv-sync.xpi (Zotero 7 plugin) from src/ and plugin/.
set -euo pipefail
cd "$(dirname "$0")"
cat src/standalone-head.js src/core.js src/standalone-tail.js > arxiv-sync.js
rm -rf build && mkdir -p build dist
cp plugin/manifest.json plugin/bootstrap.js src/core.js build/
rm -f dist/arxiv-sync.xpi
(cd build && zip -q -X -r ../dist/arxiv-sync.xpi manifest.json bootstrap.js core.js)
rm -rf build
echo "built arxiv-sync.js and dist/arxiv-sync.xpi (version $(python3 -c "import json;print(json.load(open('plugin/manifest.json'))['version'])"))"
