#!/usr/bin/env bash
# open.sh <area>: opens a weasel guided fix run over every open defect (up to 32), then writes its fixer brief with fill.sh.
set -e
case "${1:-}" in -h|--help|'') echo "usage: open.sh <area>   open a guided fix run on weasel's <area> and write its fixer brief"; exit 0;; -*) echo "open.sh: unknown flag $1" >&2; exit 2;; esac
area=$1; S=/Users/mike/src/skulkr/bin/skulkr.mjs; d=$(cd "$(dirname "$0")" && pwd)
cd /Users/mike/src/weasel
ids=$(node $S scour fix "$area" --dry --tenant weasel | sed '/^ask/,$d' | grep -oE '^  D[0-9]+' | tr -d ' ' | head -32 | paste -sd, -)
out=$(node $S scour guide "$area" --defects "$ids" --tenant weasel 2>&1); echo "$out" | tail -6
run=$(echo "$out" | grep -oE 'audit-scour-guide[0-9]+' | head -1 | grep -oE '[0-9]+$')
[ -n "$run" ] || { echo "no run opened"; exit 1; }
echo "run=$run"; "$d/fill.sh" "$run" "$area"
