#!/usr/bin/env bash
# Builds arxiv-sync.js (paste-in script), dist/arxiv-sync.xpi (Zotero plugin) and update.json (update manifest).
set -euo pipefail
cd "$(dirname "$0")"
# Zotero refuses a plugin whose manifest lacks these (see Extension.sys.mjs in Zotero's omni.ja).
python3 - <<'PY'
import json,sys
z=json.load(open('plugin/manifest.json')).get('applications',{}).get('zotero',{})
missing=[k for k in ('id','update_url','strict_min_version','strict_max_version') if not z.get(k)]
if missing: sys.exit('manifest.json: applications.zotero is missing: '+', '.join(missing))
PY
cat src/standalone-head.js src/core.js src/standalone-tail.js > arxiv-sync.js
rm -rf build && mkdir -p build dist
cp plugin/manifest.json plugin/bootstrap.js src/core.js build/
rm -f dist/arxiv-sync.xpi
(cd build && zip -q -X -r ../dist/arxiv-sync.xpi manifest.json bootstrap.js core.js)
rm -rf build
python3 - <<'PY'
import json,hashlib
m=json.load(open('plugin/manifest.json')); z=m['applications']['zotero']
h=hashlib.sha256(open('dist/arxiv-sync.xpi','rb').read()).hexdigest()
upd={"addons":{z['id']:{"updates":[{
  "version":m['version'],
  "update_link":"https://raw.githubusercontent.com/KKrampis/zotero-scripts/main/arxiv-sync/dist/arxiv-sync.xpi",
  "update_hash":"sha256:"+h,
  "applications":{"zotero":{"strict_min_version":z['strict_min_version']}}}]}}}
json.dump(upd,open('update.json','w'),indent=2); open('update.json','a').write('\n')
print('built arxiv-sync.js, dist/arxiv-sync.xpi, update.json (version %s)'%m['version'])
PY
