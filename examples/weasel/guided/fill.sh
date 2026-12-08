#!/usr/bin/env bash
# fill.sh <run> <area>: writes guided run <run>'s fixer brief from brief.md, into $SKULKR_GUIDED_OUT (default
# $TMPDIR/skulkr-guided), and prints its path. One small file per run; the OS's temp cleanup bounds the directory.
set -e
case "${1:-}" in -h|--help|'') echo "usage: fill.sh <run> <area>   write guided run <run>'s fixer brief and print its path"; exit 0;; -*) echo "fill.sh: unknown flag $1" >&2; exit 2;; esac
run=$1 area=$2
d=$(cd "$(dirname "$0")" && pwd)
out=${SKULKR_GUIDED_OUT:-${TMPDIR:-/tmp}/skulkr-guided}; mkdir -p "$out"
st=~/.local/state/weasel-skulkr/scour/fix-$run
defects=$(ls -t $st/jobs/*/scour.md | head -1)
wt=/Users/mike/src/weasel/.worktrees/audit-scour-guide$run
branch=$(git -C $wt branch --show-current)
sed -e "s|__RUN__|$run|g" -e "s|__AREA__|$area|g" -e "s|__DEFECTS__|$defects|g" -e "s|__WT__|$wt|g" -e "s|__BRANCH__|$branch|g" "$d/brief.md" > "$out/brief-$run.md"
echo "$out/brief-$run.md"
