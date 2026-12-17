#!/usr/bin/env bash
# Prints every library the shipped extension depends on, one "name  version" per
# line, sorted by name. Dev-only tools are left out (npm ls --omit=dev).
set -euo pipefail
cd "$(dirname "$0")/.."

npm ls --all --omit=dev --parseable --long \
  | awk -F: 'NR > 1 { print $2 }' \
  | sed -E 's/^(@?[^@]+)@(.+)$/\1 \2/' \
  | sort -u \
  | awk '{ printf "%-40s %s\n", $1, $2 }'
