#!/usr/bin/env bash
# Refuses any path that is unsafe to delete. It deletes nothing; the Makefile
# runs it before `rm`. A path must be a non-empty relative path inside the
# project: no absolute path, `~`, `.`, `..`, whitespace, or glob characters,
# and nothing that holds a file tracked by git.
# Usage: safe-path.sh <path>...
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "ERROR: no paths given." >&2
  exit 1
fi

for path in "$@"; do
  case "$path" in
    "" | "." | ".." | /* | "~"* | ../* | */.. | */../* | ./.. | */./..)
      echo "ERROR: refusing to remove '$path': it is empty or not a plain path inside the project." >&2
      exit 1
      ;;
    *[[:space:]*?\[\]\\]*)
      echo "ERROR: refusing to remove '$path': it has whitespace or glob characters." >&2
      exit 1
      ;;
  esac
  if git ls-files --error-unmatch -- "$path" >/dev/null 2>&1 || [ -n "$(git ls-files -- "$path" 2>/dev/null | head -n 1)" ]; then
    echo "ERROR: refusing to remove '$path': it holds files tracked by git." >&2
    exit 1
  fi
done
