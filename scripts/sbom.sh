#!/usr/bin/env bash
# Writes a CycloneDX JSON SBOM of the shipped (non-dev) libraries to
# "$SBOM_DIR/bom.json". The tool is a pinned dev dependency (package.json).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SBOM_DIR:?SBOM_DIR must be set}"
tool="node_modules/.bin/cyclonedx-npm"
if [ ! -x "$tool" ]; then
  echo "ERROR: cyclonedx-npm is missing; run 'make sbom/install'." >&2
  exit 1
fi

mkdir -p -- "$SBOM_DIR"
"$tool" --omit dev --output-format JSON --output-file "$SBOM_DIR/bom.json" --spec-version 1.6
