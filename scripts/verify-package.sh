#!/usr/bin/env bash
# Checks that a package zip is intact and holds a manifest.json whose version
# matches the expected version. Usage: verify-package.sh <zip> <version>
set -euo pipefail

zip="${1:?usage: verify-package.sh <zip> <version>}"
version="${2:?usage: verify-package.sh <zip> <version>}"

unzip -tq "$zip" >/dev/null
manifest_version="$(unzip -p "$zip" manifest.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')"
if [ "$manifest_version" != "$version" ]; then
  echo "ERROR: manifest version $manifest_version does not match $version." >&2
  exit 1
fi
echo "Verified $zip (version $version)."
