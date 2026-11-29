#!/bin/bash
# The 2,600 arm's second round (docs/TODO.md "Delve the 2,600 arm again after its fixes"): each part delved fresh at
# main's tip once its fix run has landed, to test whether two cheap rounds at 2,600 lines match one at 1,000.
# Not started. Run after the fix queue has drained these parts:
#   nohup scripts/secondRound2600.sh > .playwright-mcp/logs/second-round-2600.log 2>&1 &
cd "$(dirname "$0")/.." || exit 1
parts=(apps.draw.src.dev_1 apps.draw.src.dev_2 apps.site.demos.part1_1 apps.site.demos.part1_2 apps.site.demos.part2_1
  apps.site.demos.part2_2 apps.site.demos.part3_1 apps.site.demos.part3_2 apps.site_1 apps.site_2 apps.site_3
  core.canvas.SceneCanvas.part2_1 core.canvas.SceneCanvas.part2_2 core.canvas.part1_1 core.canvas.part1_2)
queued=$(node bin/skulkr.mjs scour queue ls --tenant weasel)
for p in "${parts[@]}"; do
  if grep -q "^$p " <<<"$queued"; then echo "refusing: $p is still on the fix queue, so a fresh delve would read unfixed code"; exit 1; fi
done
n=0
for p in "${parts[@]}"; do
  n=$((n + 1))
  # A fix can move a part's lines enough to recut its parent; a part gone from main's cut fails its delve, and the rest go on.
  echo "$n/${#parts[@]} $p"
  node bin/skulkr.mjs scour delve "$p" --fresh --tenant weasel
done
