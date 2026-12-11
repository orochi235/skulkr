#!/usr/bin/env bash
# group.sh <area> <area>…: opens a weasel guided group over the areas (up to 32 open defects each, one shared branch),
# then writes its fixer brief from brief.md into $SKULKR_GUIDED_OUT (default $TMPDIR/skulkr-guided) and prints its path.
set -e
case "${1:-}" in -h|--help|'') echo "usage: group.sh <area> <area>…   open a guided group on weasel's areas and write its fixer brief"; exit 0;; -*) echo "group.sh: unknown flag $1" >&2; exit 2;; esac
S=/Users/mike/src/skulkr/bin/skulkr.mjs; d=$(cd "$(dirname "$0")" && pwd)
out=${SKULKR_GUIDED_OUT:-${TMPDIR:-/tmp}/skulkr-guided}; mkdir -p "$out"
cd /Users/mike/src/weasel
log=$(node $S scour drive "$@" --tenant weasel 2>&1) || { echo "$log"; exit 1; }
echo "$log"
wt=$(echo "$log" | sed -n 's/^.*worktree: //p' | head -1)
branch=$(echo "$log" | sed -n 's/^.*branch: \([^ ]*\) at .*/\1/p' | head -1)
run=$(echo "$log" | sed -n 's/^.*guided group fix \([0-9]*\).*/\1/p' | head -1)
[ -n "$wt" ] && [ -n "$run" ] || { echo "no group opened"; exit 1; }
defects=$(echo "$log" | sed -n 's/^.*: guided fix [0-9]*, .*; defects: //p' | sed 's/^/- `/; s/$/`/')
first=$1
brief="$out/brief-$run.md"
{
  echo "# Guided group $run: one fixer over weasel areas $*"
  echo
  echo "This is a guided group: several areas share one worktree and branch. Below, wherever the brief names one"
  echo "defects file, read every one of these; each is one area's defects, and ids repeat across areas:"
  echo
  echo "$defects"
  echo
  echo "Every commit names each defect it fixes with its area, one trailer line per defect, in place of the single"
  echo "\`Defect: D3, D7\` line the brief shows: \`Defect: $first D3\` then \`Defect: $2 D7\`. A bare \`Defect: D3\` counts for no area."
  echo "Report each defect as \`<area> Dn: …\`. Post progress with \`scour drive $first say\`, naming the area in the message; record a question with \`scour drive <its area> ask Dn\`."
  echo
  sed -e "s|__RUN__|$run|g" -e "s|__AREA__|$first|g" -e "s|__DEFECTS__|the defects files listed above|g" -e "s|__WT__|$wt|g" -e "s|__BRANCH__|$branch|g" "$d/brief.md" | sed 1d
} > "$brief"
echo "brief: $brief"
