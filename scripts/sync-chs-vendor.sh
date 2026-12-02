#!/usr/bin/env bash
#
# Refresh the vendored CHS packages from the monorepo's built output.
#
#   scripts/sync-chs-vendor.sh
#   CHS_PACKAGES=/path/to/packages scripts/sync-chs-vendor.sh
#
# Vendoring (rather than npm install) keeps this repo dependency-free: the site
# has no package.json and Cloudflare builds it without an install step. The
# packages are zero-dependency ESM, so the browser loads them natively.
# Source of truth stays the monorepo package; this script is the only way the
# copies should change.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC="${CHS_PACKAGES:-$HOME/WebProjects/chester-hill-solutions/packages}"
DEST="$ROOT/site/js/vendor/chester-hill-solutions"
PKGS=(search-params sort)

for pkg in "${PKGS[@]}"; do
  if [ ! -d "$SRC/$pkg/dist" ]; then
    echo "missing $SRC/$pkg/dist — build it first: (cd $SRC/$pkg && bun run build)" >&2
    exit 1
  fi
  rm -rf "$DEST/$pkg"
  mkdir -p "$DEST/$pkg"
  cp "$SRC/$pkg"/dist/*.js "$DEST/$pkg/"
done

node - "$SRC" "$DEST" "${PKGS[@]}" <<'JS'
const fs = require('fs');
const path = require('path');
const [src, dest, ...pkgs] = process.argv.slice(2);
const lines = ['# Vendored CHS packages', '',
  'Copied from `@chester-hill-solutions/*` build output by `scripts/sync-chs-vendor.sh`.',
  'Do not edit these files by hand; change the package and re-run the script.', ''];
for (const pkg of pkgs) {
  const meta = JSON.parse(fs.readFileSync(path.join(src, pkg, 'package.json'), 'utf8'));
  lines.push(`- \`${meta.name}\` ${meta.version}`);
}
lines.push('', `Synced ${new Date().toISOString().slice(0, 10)}.`, '');
fs.writeFileSync(path.join(dest, 'VERSIONS.md'), lines.join('\n'));
console.log(`synced ${pkgs.join(', ')}`);
JS
